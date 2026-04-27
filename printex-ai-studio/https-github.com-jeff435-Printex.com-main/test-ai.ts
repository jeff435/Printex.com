import dotenv from "dotenv";
dotenv.config();

import { askAI } from "./src/ai/gemini";

askAI("Say hello in a creative way").then(console.log);
