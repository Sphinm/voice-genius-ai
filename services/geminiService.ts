import { GoogleGenAI } from "@google/genai";

/**
 * Step 0: Parse URL Content (Crawler Mode)
 * Hybrid Strategy:
 * 1. Try to fetch client-side (works if CORS is allowed).
 * 2. If fetch fails (CORS), use Gemini with Google Search to reconstruct content.
 */
export const parseUrlContent = async (url: string): Promise<string> => {
  const ai = new GoogleGenAI({ apiKey: process.env.API_KEY });

  // --- Attempt 1: Direct Client-Side Fetch ---
  try {
    console.log("Attempting direct fetch for:", url);
    const response = await fetch(url, { method: 'GET' });
    
    if (response.ok) {
      const html = await response.text();
      // If we got HTML, ask Gemini to clean it
      console.log("Direct fetch success. Cleaning HTML...");
      const cleanResponse = await ai.models.generateContent({
        model: 'gemini-2.5-flash',
        contents: `You are a HTML content extractor.
The user has provided raw HTML from a website.
**Task:** Extract the main article text from this HTML.
**Input HTML:**
${html.substring(0, 30000)} ... (truncated)

**Instructions:**
- Ignore scripts, styles, navbars, and footers.
- Return ONLY the clean, readable article text in Markdown format.`,
        config: { temperature: 0.1 }
      });
      return cleanResponse.text || "Failed to extract text from HTML.";
    }
  } catch (fetchError) {
    console.warn("Direct fetch failed (likely CORS). Falling back to Gemini Search.", fetchError);
  }

  // --- Attempt 2: Gemini Search Fallback ---
  try {
    const response = await ai.models.generateContent({
      model: 'gemini-2.5-flash',
      contents: `I need to read the article located at this URL: ${url}

**Task:**
Please use Google Search to find the full text or a detailed summary of this specific article.

**Instructions:**
1.  Search for the URL or the article title to find its content.
2.  If you find the content, output the **full main text** of the article as closely as possible.
3.  If you cannot find the full text, provide a **very detailed summary** of what the page is about based on search results.
4.  Format the output as clean Markdown.
5.  Do not include "I cannot access..." generic refusals. Just do your best with the search results available.`,
      config: {
        tools: [{ googleSearch: {} }],
        temperature: 0.1,
      }
    });

    const text = response.text;
    if (!text || text.length < 50) {
        return `[Could not parse content from ${url}. The website might be blocking access. Please try copying and pasting the text manually.]`;
    }
    return text;
  } catch (error) {
    console.error("URL parsing failed", error);
    return `[Error parsing URL: ${url}. Please paste text manually.]`;
  }
};

/**
 * Step 1: Refine Transcription (Fix ASR Errors & Mixed Language)
 */
export const refineTranscription = async (rawText: string): Promise<string> => {
  try {
    const ai = new GoogleGenAI({ apiKey: process.env.API_KEY });

    const response = await ai.models.generateContent({
      model: 'gemini-2.5-flash',
      contents: `You are an expert technical editor.
The following text is a raw output from a speech-to-text engine (ASR). It involves a technical discussion in Chinese, often mixed with English technical terms.

**Task:**
Correct the transcription to fix phonetic errors, absurd characters, and missing context. 
Specifically, ensure English technical terms (e.g., React, DOM, API, diff, optimization, nodes) are correctly written in English, not transliterated into Chinese characters (e.g., fix "瑞克特" to "React").
Fix punctuation and segmentation.
Do NOT summarize. Return the full, corrected transcription text only.

**Raw Text:**
${rawText}`,
      config: {
        temperature: 0.1, // Low temperature for factual correction
      }
    });

    return response.text || rawText;
  } catch (error) {
    console.error("Refining transcription failed", error);
    // If refinement fails, fallback to raw text so the user isn't blocked
    return rawText;
  }
};

/**
 * Step 2: Summarize Transcription or URL Content
 */
export const summarizeTranscription = async (input: string): Promise<string> => {
  try {
    const ai = new GoogleGenAI({ apiKey: process.env.API_KEY });

    // Detect if the input is likely a single URL (Fallback logic if parsing wasn't done beforehand)
    const trimmedInput = input.trim();
    const isUrl = /^(https?:\/\/[^\s]+)$/i.test(trimmedInput);

    let tools = undefined;
    let contextPrompt = "transcription of a technical conversation";
    
    // If it's a URL (and somehow passed through without parsing), enable Search as a backup
    if (isUrl) {
      tools = [{ googleSearch: {} }];
      contextPrompt = "content of the provided webpage/article";
    } else {
        contextPrompt = "text content";
    }

    const response = await ai.models.generateContent({
      model: 'gemini-2.5-flash',
      contents: `You are an expert AI technical writer and note-taker.

Your task is to summarize the following ${contextPrompt}.

**Input Source:**
${input}

**Requirements:**
1.  **Language**: The output must be bilingual: **Simplified Chinese (简体中文)** and **English**.
2.  **Formatting**: 
    - Use Markdown.
    - Highlight technical terms (e.g., React, DOM, API, diff) using \`code formatting\`.
    - Do not translate standard English technical terms into Chinese.
3.  **Context Identification**:
    - If it's a conversation, infer distinct speakers (e.g., **Speaker 1**, **Questioner**).
    - If it's an article or text, refer to **The Author** or **Key Point**.

**Output Structure:**

## 摘要 (Chinese Summary)
[Summary in Simplified Chinese.]

## Summary (English)
[Summary in English.]

## 关键要点 (Key Points)
*   **[Speaker/Author]**: [Point in Simplified Chinese] (English: [Point in English])
*   **[Speaker/Author]**: [Point in Simplified Chinese] (English: [Point in English])

## 待办事项 / Action Items
(Include only if specific tasks are mentioned)
*   [ ] [Task]
`,
      config: {
        temperature: 0.2, 
        tools: tools,
      }
    });

    return response.text || "";
  } catch (error) {
    console.error("Summarization failed", error);
    throw new Error("Failed to generate summary.");
  }
};