// Run: node --env-file=.env sarvam-test.mjs
import { SarvamAIClient } from "sarvamai";

const apiKey = process.env.SARVAM_API_KEY;
if (!apiKey) {
  console.error("SARVAM_API_KEY is not set. Add it to .env and try again.");
  process.exit(1);
}

const client = new SarvamAIClient({ apiSubscriptionKey: apiKey });

const response = await client.chat.completions({
  model: "sarvam-105b-conversations",
  messages: [{ role: "user", content: "Say hello in Hindi and English, in one line." }],
});

console.log(response.choices[0]?.message?.content);
