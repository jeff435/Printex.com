import { GoogleGenAI, Type } from "@google/genai";

const apiKey = process.env.GEMINI_API_KEY;
const ai = apiKey ? new GoogleGenAI({ apiKey }) : null;

export const isAiReady = !!ai;

export interface ExtractedItem {
  partNumber: string;
  description: string;
  quantity: number;
  unitPrice?: number;
  category?: string;
  warehouse?: string;
}

export interface InvoiceData {
  type: 'PURCHASE' | 'SALES';
  items: ExtractedItem[];
}

export async function enhanceInvoiceParsing(rawText: string): Promise<InvoiceData | null> {
  if (!ai) return null;

  try {
    const response = await ai.models.generateContent({
      model: "gemini-3-flash-preview",
      contents: `Extract invoice items from this text. 
      Detect if it is a PURCHASE (stock increase, supplier invoice) or SALES (stock decrease, customer quote/invoice).
      Return JSON only.
      
      Text:
      ${rawText}`,
      config: {
        responseMimeType: "application/json",
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            type: { type: Type.STRING, enum: ['PURCHASE', 'SALES'] },
            items: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  partNumber: { type: Type.STRING, description: "Part Number or SKU if present" },
                  description: { type: Type.STRING, description: "Full item description or name" },
                  quantity: { type: Type.NUMBER, description: "Quantity of items" },
                  unitPrice: { type: Type.NUMBER, description: "Price per unit if present" },
                  category: { type: Type.STRING, description: "Suggested category (e.g. Mechanical, Electrical, Pneumatic)" },
                  warehouse: { type: Type.STRING, description: "Suggested warehouse based on context" }
                },
                required: ["description", "quantity"]
              }
            }
          },
          required: ["type", "items"]
        }
      }
    });

    if (!response.text) return null;
    return JSON.parse(response.text.trim()) as InvoiceData;
  } catch (error) {
    console.error("Gemini enhancement failed:", error);
    return null;
  }
}

export async function suggestItemCorrections(name: string, partNumber: string): Promise<{ description: string, partNumber: string, category: string } | null> {
  if (!ai) return null;

  try {
    const response = await ai.models.generateContent({
      model: "gemini-3-flash-preview",
      contents: `Correct this inventory item name and part number for consistency. 
      Suggest a category from {Mechanical, Electrical, Pneumatic, Consumables, Tools, Electronics}.
      
      Item: ${name}
      PN: ${partNumber}`,
      config: {
        responseMimeType: "application/json",
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            description: { type: Type.STRING },
            partNumber: { type: Type.STRING },
            category: { type: Type.STRING }
          },
          required: ["description", "partNumber", "category"]
        }
      }
    });

    if (!response.text) return null;
    return JSON.parse(response.text.trim());
  } catch (error) {
    console.error("Gemini correction failed:", error);
    return null;
  }
}

export async function continueChat(history: { role: 'user' | 'model', parts: { text: string }[] }[]): Promise<string | null> {
  if (!ai) return null;

  try {
    const response = await ai.models.generateContent({
      model: "gemini-3-flash-preview",
      contents: history,
      config: {
        systemInstruction: "You are Printex Assistant, an inventory expert. Be concise and professional."
      }
    });
    return response.text || null;
  } catch (error) {
    console.error("Gemini chat failed:", error);
    return null;
  }
}

export async function suggestPartNumber(description: string): Promise<string | null> {
  if (!ai) return null;

  try {
    const response = await ai.models.generateContent({
      model: "gemini-3-flash-preview",
      contents: `Suggest a concise industrial part number for: "${description}". Format like PR-XXXX. Return JSON only.`,
      config: {
        responseMimeType: "application/json",
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            partNumber: { type: Type.STRING }
          },
          required: ["partNumber"]
        }
      }
    });
    const data = JSON.parse(response.text || '{}');
    return data.partNumber || null;
  } catch (error) {
    console.error("Gemini PN suggestion failed:", error);
    return null;
  }
}

export async function enhanceSearchRelevance(query: string, items: any[]): Promise<any[] | null> {
  if (!ai || items.length === 0) return null;

  try {
    const response = await ai.models.generateContent({
      model: "gemini-3-flash-preview",
      contents: `Given the search query: "${query}", rank these inventory items by relevance. 
      Return the IDs of the top 20 most relevant items in order.
      
      Items:
      ${items.map(i => `ID:${i.id} | PN:${i.partNumber} | Desc:${i.description}`).join('\n')}`,
      config: {
        responseMimeType: "application/json",
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            relevantIds: { type: Type.ARRAY, items: { type: Type.STRING } }
          },
          required: ["relevantIds"]
        }
      }
    });

    const data = JSON.parse(response.text || '{}');
    if (!data.relevantIds) return null;

    // Filter and sort items based on Gemini's ranking
    const sorted = data.relevantIds
      .map((id: string) => items.find(item => item.id === id))
      .filter(Boolean);
    
    return sorted;
  } catch (error) {
    console.error("Gemini search enhancement failed:", error);
    return null;
  }
}
