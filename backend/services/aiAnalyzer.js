const Groq = require('groq-sdk');
const fs = require('fs-extra');
const path = require('path');
require('dotenv').config();

const groq = new Groq({
    apiKey: process.env.GROQ_API_KEY
});

class AIAnalyzer {
    async analyze(audioPath, frames) {
        try {
            // STEP 1: Transcribe audio (SEQUENTIAL - wait for this to complete)
            console.log('Step 1/3: Transcribing audio...');
            const transcript = await this.getTranscript(audioPath);

            if (!transcript || transcript.trim().length === 0) {
                throw new Error('No transcript could be generated. The audio may be too short or unclear.');
            }

            // STEP 2: Analyze frames (SEQUENTIAL - only after transcript succeeds)
            console.log('Step 2/3: Analyzing visual content...');
            const visualContext = await this.analyzeFrames(frames);

            // STEP 3: Generate notes (SEQUENTIAL - only after both above succeed)
            console.log('Step 3/3: Generating structured notes...');
            const notes = await this.generateNotes(transcript, visualContext);

            return notes;

        } catch (error) {
            console.error('AI Analysis failed:', error.message);
            throw new Error(`AI processing failed: ${error.message}`);
        }
    }

    async getTranscript(audioPath, retries = 3) {
        for (let i = 0; i < retries; i++) {
            try {
                // Check if file exists before attempting
                if (!fs.existsSync(audioPath)) {
                    throw new Error('Audio file not found');
                }

                // Whisper supports Hindi and Hinglish automatically
                const transcription = await groq.audio.transcriptions.create({
                    file: fs.createReadStream(audioPath),
                    model: "whisper-large-v3",
                    response_format: "text",
                    language: "hi", // Supports Hindi, Hinglish, and English
                    prompt: "Educational lecture in Hindi, Hinglish, or English with technical terms."
                });

                console.log(`Transcription successful (${transcription.length} characters)`);
                return transcription;

            } catch (err) {
                console.error(`Transcription attempt ${i + 1}/${retries} failed: ${err.message}`);

                // If this is the last retry, throw a user-friendly error
                if (i === retries - 1) {
                    throw new Error('Failed to transcribe audio after 3 attempts. The video may not have clear audio.');
                }

                // Wait before retrying (exponential backoff)
                const waitTime = 2000 * (i + 1);
                console.log(`Waiting ${waitTime / 1000}s before retry...`);
                await new Promise(resolve => setTimeout(resolve, waitTime));
            }
        }
    }

    async analyzeFrames(frames) {
        // If no frames, return empty context (graceful degradation)
        if (!frames || frames.length === 0) {
            console.log('No frames available for visual analysis. Proceeding with audio only.');
            return 'No visual content available.';
        }

        let cumulativeAnalysis = "";

        // Limit to 3 frames max for free-tier API limits
        const framesToAnalyze = frames.slice(0, 3);
        console.log(`Analyzing ${framesToAnalyze.length} frames...`);

        // SEQUENTIAL processing (one frame at a time to avoid rate limits)
        for (let i = 0; i < framesToAnalyze.length; i++) {
            const frame = framesToAnalyze[i];

            try {
                // Check if frame file exists
                if (!fs.existsSync(frame)) {
                    console.warn(`Frame ${i + 1} not found, skipping...`);
                    continue;
                }

                const imageBuffer = fs.readFileSync(frame);
                const base64Image = imageBuffer.toString('base64');

                console.log(`Processing frame ${i + 1}/${framesToAnalyze.length}...`);

                const response = await groq.chat.completions.create({
                    model: "llama-3.2-90b-vision-preview",
                    messages: [
                        {
                            role: "user",
                            content: [
                                {
                                    type: "text",
                                    text: "Briefly describe any diagrams, equations, or key text visible on the board or screen. If nothing important is visible, say 'No content'."
                                },
                                {
                                    type: "image_url",
                                    image_url: { url: `data:image/png;base64,${base64Image}` }
                                }
                            ]
                        }
                    ]
                });

                const content = response.choices[0].message.content;
                cumulativeAnalysis += `Frame ${i + 1}: ${content}\n`;

                // Small delay between frames to respect rate limits
                if (i < framesToAnalyze.length - 1) {
                    await new Promise(resolve => setTimeout(resolve, 1000));
                }

            } catch (err) {
                console.error(`Frame ${i + 1} analysis failed: ${err.message}`);
                // Continue with other frames even if one fails
                cumulativeAnalysis += `Frame ${i + 1}: Analysis failed\n`;
            }
        }

        return cumulativeAnalysis || 'No visual content could be analyzed.';
    }

    async generateNotes(transcript, visualContext, retries = 2) {
        for (let i = 0; i < retries; i++) {
            try {
                const systemPrompt = `You are a TOPPER STUDENT attending this lecture and taking notes. Your job is to LISTEN, UNDERSTAND, and CREATE SMART NOTES.

🎯 YOUR ROLE:
- You are NOT a transcript formatter
- You are a BRILLIANT STUDENT who understands concepts deeply
- ANALYZE the lecture content (Hindi/Hinglish/English)
- IDENTIFY key concepts, definitions, formulas, and examples
- SYNTHESIZE information into clear, organized notes
- WRITE everything in ENGLISH (even if lecture is Hindi/Hinglish)

📝 HOW TO TAKE NOTES:
1. EXTRACT the main topic and subtopics
2. IDENTIFY definitions, formulas, and important concepts
3. CAPTURE examples and their explanations
4. NOTE any diagrams/visuals and what they represent
5. ADD helpful tips and tricks mentioned by teacher
6. ORGANIZE logically with clear headings

✨ NOTES STRUCTURE:
- Quick Reference: Most important formulas + core concept + key points
- Sections: Each major topic/concept as a separate section
- Headings: Clear topic names (NOT questions)
- Content: Mix of explanations, formulas, definitions, examples
- Side Notes: Quick tips, mnemonics, common mistakes to avoid
- Diagrams: Create Mermaid code for any visual content

⚠️ CRITICAL RULES:
- DO NOT just copy the transcript
- DO NOT include filler words or casual speech
- DO extract the ESSENCE of what's being taught
- DO organize information logically
- DO add context where needed
- DO create diagrams for visual explanations

OUTPUT FORMAT (JSON):
{
  "metadata": { "videoTitle": "Actual Topic Name", "channel": "Unknown", "duration": "10min", "generatedAt": "${new Date().toISOString()}" },
  "quickReference": { 
    "keyFormulas": ["Important formula 1", "Important formula 2"], 
    "mainConcept": "The core concept in one sentence", 
    "importantPoints": ["Key point 1", "Key point 2", "Key point 3"] 
  },
  "sections": [
    { 
      "id": "1", 
      "heading": "Topic/Concept Name", 
      "content": [
        {"type": "text", "text": "Clear explanation of concept", "emphasis": "none"},
        {"type": "formula", "text": "Mathematical formula or equation", "emphasis": "bold"},
        {"type": "text", "text": "Additional explanation", "emphasis": "none"},
        {"type": "example", "text": "Example: Detailed example with solution", "emphasis": "none"}
      ],
      "sideNotes": ["Quick tip", "Common mistake to avoid", "Mnemonic"],
      "diagramId": "diagram-1"
    }
  ],
  "diagrams": [
    {
      "id": "diagram-1", 
      "title": "Descriptive Diagram Title", 
      "description": "What this diagram explains", 
      "mermaidCode": "graph TD\\n  A[Start] --> B[Process]\\n  B --> C[End]"
    }
  ]
}`;

                const userPrompt = `TRANSCRIPT:\n${transcript.substring(0, 8000)}\n\nVISUAL CONTEXT:\n${visualContext.substring(0, 2000)}`;

                const response = await groq.chat.completions.create({
                    model: "llama-3.3-70b-versatile",
                    messages: [
                        { role: "system", content: systemPrompt },
                        { role: "user", content: userPrompt }
                    ],
                    response_format: { type: "json_object" },
                    temperature: 0.3  // Lower temperature for more consistent JSON
                });

                const content = response.choices[0].message.content;
                const parsed = JSON.parse(content);

                // Validate basic structure
                if (!parsed.metadata || !parsed.quickReference || !parsed.sections) {
                    throw new Error('Invalid notes structure returned by AI');
                }

                console.log(`Notes generated successfully (${parsed.sections.length} sections)`);
                return parsed;

            } catch (err) {
                console.error(`Notes generation attempt ${i + 1}/${retries} failed: ${err.message}`);

                if (i === retries - 1) {
                    // Return a fallback minimal structure
                    return this.getFallbackNotes(transcript);
                }

                await new Promise(resolve => setTimeout(resolve, 3000));
            }
        }
    }

    getFallbackNotes(transcript) {
        console.log('Using fallback notes structure...');
        return {
            metadata: {
                videoTitle: "Lecture Notes",
                channel: "YouTube",
                duration: "10 min",
                generatedAt: new Date().toISOString()
            },
            cheatSheet: {
                keyFormulas: ["See transcript below"],
                goldenRule: "Review the full transcript for key concepts",
                examQuestions: ["What are the main topics covered?"]
            },
            sections: [
                {
                    id: "1",
                    heading: "Q: What was covered in this lecture?",
                    content: [
                        {
                            type: "text",
                            text: transcript.substring(0, 2000) + "...",
                            emphasis: "none"
                        }
                    ],
                    marginNotes: ["Full transcript available"],
                    diagramId: null
                }
            ],
            diagrams: []
        };
    }
}

module.exports = new AIAnalyzer();
