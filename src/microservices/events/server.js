const http = require('node:http');
const { randomUUID } = require('node:crypto');
const { Kafka } = require('kafkajs');

const Ajv = require('ajv');
const addFormats = require('ajv-formats');
const schemas = require('./schemas.json');
const ajv = new Ajv();
addFormats(ajv);
const validate = Object.fromEntries(Object.entries(schemas).map(([type, schema]) => [type, ajv.compile(schema)]));
const kafka = new Kafka({ clientId: 'cinemaabyss-events', brokers: (process.env.KAFKA_BROKERS || 'kafka:9092').split(',') });
const producer = kafka.producer();
const consumer = kafka.consumer({ groupId: 'cinemaabyss-events' });
let ready = false;

const server = http.createServer(async (req, res) => {
  const respond = (code, body) => res.writeHead(code, { 'content-type': 'application/json' }).end(JSON.stringify(body));
  const path = req.url.split('?')[0];
  if (path === '/api/events/health' && req.method === 'GET') return respond(ready ? 200 : 503, { status: ready });
  const match = /^\/api\/events\/(movie|user|payment)$/.exec(path);
  if (!match) return respond(404, { error: 'Unknown endpoint' });
  if (req.method !== 'POST') return respond(405, { error: 'POST required' });
  const type = match[1];
  let payload;
  try {
    const chunks = [];
    let size = 0;
    for await (const chunk of req) {
      size += chunk.length;
      if (size > 262144) return respond(413, { error: 'Payload too large' });
      chunks.push(chunk);
    }
    payload = JSON.parse(Buffer.concat(chunks).toString());
    if (!validate[type](payload)) {
      return respond(400, { error: 'Invalid event fields' });
    }
  } catch { return respond(400, { error: 'Invalid JSON' }); }
  if (!ready) return respond(500, { error: 'Kafka unavailable' });
  const event = { id: randomUUID(), type, timestamp: new Date().toISOString(), payload };
  try {
    const [record] = await producer.send({ topic: `${type}-events`, messages: [{ key: String(payload[`${type}_id`]), value: JSON.stringify(event) }] });
    respond(201, { status: 'success', partition: record.partition, offset: Number(record.baseOffset), event });
  } catch { respond(500, { error: 'Kafka publication failed' }); }
});

async function start() {
  await producer.connect();
  await consumer.connect();
  await consumer.subscribe({ topics: Object.keys(schemas).map(type => `${type}-events`), fromBeginning: true });
  await consumer.run({ eachMessage: async ({ topic, partition, message }) => {
    const { id, type } = JSON.parse(message.value.toString());
    console.log(JSON.stringify({ processed: id, type, topic, partition, offset: message.offset }));
  } });
  ready = true;
}
consumer.on(consumer.events.CRASH, ({ payload }) => { if (!payload.restart) process.exit(1); });
server.listen(Number(process.env.PORT || 8082));
start().catch(error => { console.error(error.message); process.exit(1); });
