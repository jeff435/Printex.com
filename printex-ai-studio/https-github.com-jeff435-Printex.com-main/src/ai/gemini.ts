import { GoogleGenerativeAI } from "@google/generative-ai";

const API_KEY =
  typeof import.meta !== "undefined" &&
  import.meta.env &&
  import.meta.env.VITE_GEMINI_KEY
    ? import.meta.env.VITE_GEMINI_KEY
    : process.env.GEMINI_KEY;

const genAI = new GoogleGenerativeAI(API_KEY as string);

export async function askAI(prompt: string) {
  const model = genAI.getGenerativeModel({ model: "gemini-1.5-flash" });

  const result = await model.generateContent(prompt);
  return result.response.text();
}
