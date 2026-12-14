// Keep the inherited API key out of Pi's ambient provider lookup, including after logout.
export default function noOpenAIKeyFallback() {
  delete process.env.OPENAI_API_KEY;
}
