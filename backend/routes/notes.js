const express = require('express');
const router = express.Router();
const videoProcessor = require('../services/videoProcessor');
const aiAnalyzer = require('../services/aiAnalyzer');
const diagramGenerator = require('../services/diagramGenerator');
const path = require('path');
const fs = require('fs-extra');
const { v4: uuidv4 } = require('uuid');

// In-memory job status storage
const jobs = new Map();

// Auto-cleanup old jobs after 1 hour
setInterval(() => {
    const oneHourAgo = Date.now() - (60 * 60 * 1000);
    for (const [jobId, job] of jobs.entries()) {
        if (job.createdAt < oneHourAgo) {
            console.log(`Auto-cleaning old job: ${jobId}`);
            jobs.delete(jobId);
        }
    }
}, 15 * 60 * 1000);

// Background job processor
async function processJob(jobId, youtubeUrl) {
    let sessionId = null;
    const startTime = Date.now();

    try {
        console.log(`[Job ${jobId}] Starting processing pipeline...`);

        // STAGE 1: Video Processing
        jobs.set(jobId, {
            status: 'processing',
            stage: 'Downloading first 10 minutes of audio and video...',
            progress: 5,
            createdAt: startTime
        });

        let videoData;
        try {
            videoData = await videoProcessor.process(youtubeUrl);
            sessionId = videoData.sessionId;
        } catch (videoError) {
            throw new Error(`Video download failed: ${videoError.message}. Please check the YouTube URL.`);
        }

        // STAGE 2: Audio Transcription
        jobs.set(jobId, {
            status: 'processing',
            stage: 'Transcribing audio with Whisper AI...',
            progress: 25,
            createdAt: startTime
        });

        let notesJson;
        try {
            notesJson = await aiAnalyzer.analyze(videoData.audioPath, videoData.frames);
        } catch (aiError) {
            throw new Error(`AI analysis failed: ${aiError.message}`);
        }

        // STAGE 3: Diagram Generation
        jobs.set(jobId, {
            status: 'processing',
            stage: 'Generating diagrams...',
            progress: 65,
            createdAt: startTime
        });

        try {
            if (notesJson.diagrams && notesJson.diagrams.length > 0) {
                const processedDiagrams = await diagramGenerator.generate(notesJson.diagrams, sessionId);

                if (processedDiagrams.length > 0) {
                    notesJson.sections.forEach(section => {
                        if (section.diagramId) {
                            section.diagram = processedDiagrams.find(d => d.id === section.diagramId);
                        }
                    });
                }
            }
        } catch (diagramError) {
            console.error(`Diagram generation failed: ${diagramError.message}`);
            notesJson.diagrams = [];
        }

        // SUCCESS - Store notes data
        const totalTime = Math.round((Date.now() - startTime) / 1000);
        jobs.set(jobId, {
            status: 'complete',
            stage: `Ready to view! (Completed in ${totalTime}s)`,
            progress: 100,
            notesData: notesJson,
            sessionId,
            createdAt: startTime
        });

        console.log(`[Job ${jobId}] Processing complete in ${totalTime}s`);

    } catch (error) {
        console.error(`[Job ${jobId}] Pipeline error:`, error.message);

        jobs.set(jobId, {
            status: 'failed',
            stage: 'Processing failed',
            progress: 0,
            error: error.message || 'An unexpected error occurred.',
            createdAt: startTime
        });

        if (sessionId) {
            try {
                await videoProcessor.cleanup(sessionId);
            } catch (cleanupError) {
                console.error(`Cleanup error: ${cleanupError.message}`);
            }
        }
    }
}

// POST /api/generate-notes
router.post('/generate-notes', async (req, res) => {
    try {
        const { youtubeUrl } = req.body;

        if (!youtubeUrl) {
            return res.status(400).json({ error: 'YouTube URL is required' });
        }

        if (!youtubeUrl.includes('youtube.com') && !youtubeUrl.includes('youtu.be')) {
            return res.status(400).json({ error: 'Please provide a valid YouTube URL' });
        }

        const runningJobs = Array.from(jobs.values()).filter(j => j.status === 'processing').length;
        if (runningJobs >= 3) {
            return res.status(429).json({
                error: 'Server is busy. Please try again in a few minutes.',
                retryAfter: 60
            });
        }

        const jobId = uuidv4();

        jobs.set(jobId, {
            status: 'queued',
            stage: 'Starting pipeline...',
            progress: 0,
            createdAt: Date.now()
        });

        processJob(jobId, youtubeUrl).catch(err => {
            console.error(`Unhandled error in processJob: ${err.message}`);
        });

        res.json({
            jobId,
            message: 'Job started successfully.'
        });

    } catch (error) {
        console.error('Error starting job:', error);
        res.status(500).json({ error: 'Failed to start job.' });
    }
});

// GET /api/status/:jobId
router.get('/status/:jobId', (req, res) => {
    try {
        const { jobId } = req.params;

        if (!jobs.has(jobId)) {
            return res.status(404).json({ error: 'Job not found' });
        }

        const job = jobs.get(jobId);
        const { createdAt, notesData, sessionId, ...publicJob } = job;

        res.json(publicJob);

    } catch (error) {
        console.error('Error checking status:', error);
        res.status(500).json({ error: 'Failed to check job status' });
    }
});

// GET /api/notes/:jobId
// Returns the notes data for preview
router.get('/notes/:jobId', async (req, res) => {
    try {
        const { jobId } = req.params;

        if (!jobs.has(jobId)) {
            return res.status(404).json({ error: 'Job not found' });
        }

        const job = jobs.get(jobId);

        if (job.status === 'failed') {
            return res.status(400).json({ error: job.error || 'Job failed' });
        }

        if (job.status !== 'complete') {
            return res.status(400).json({
                error: 'Notes not ready yet',
                status: job.status,
                progress: job.progress
            });
        }

        res.json(job.notesData);

    } catch (error) {
        console.error('Error fetching notes:', error);
        res.status(500).json({ error: 'Failed to fetch notes' });
    }
});

// GET /api/download/:jobId
// Downloads notes as JSON file
router.get('/download/:jobId', async (req, res) => {
    try {
        const { jobId } = req.params;

        if (!jobs.has(jobId)) {
            return res.status(404).json({ error: 'Job not found' });
        }

        const job = jobs.get(jobId);

        if (job.status !== 'complete') {
            return res.status(400).json({ error: 'Notes not ready yet' });
        }

        // Send as downloadable JSON
        res.setHeader('Content-Type', 'application/json');
        res.setHeader('Content-Disposition', 'attachment; filename="TopNotes.json"');
        res.json(job.notesData);

        // Cleanup after download
        setTimeout(async () => {
            try {
                if (job.sessionId) {
                    await videoProcessor.cleanup(job.sessionId);
                }
                jobs.delete(jobId);
                console.log(`[Job ${jobId}] Cleaned up`);
            } catch (cleanupError) {
                console.error(`Cleanup error: ${cleanupError.message}`);
            }
        }, 10000);

    } catch (error) {
        console.error('Error downloading notes:', error);
        res.status(500).json({ error: 'Failed to download notes' });
    }
});

module.exports = router;
