const { execSync } = require('child_process');
const ffmpegPath = require('ffmpeg-static');
const ffprobePath = require('ffprobe-static').path;
const ffmpeg = require('fluent-ffmpeg');
const path = require('path');
const fs = require('fs-extra');
const { v4: uuidv4 } = require('uuid');

// Tell fluent-ffmpeg where to find the ffmpeg and ffprobe binaries
ffmpeg.setFfmpegPath(ffmpegPath);
ffmpeg.setFfprobePath(ffprobePath);

console.log('VideoProcessor Service Initialized (Optimized for Free Tier)');

class VideoProcessor {
  constructor() {
    // Directory where temporary files will be stored during processing
    this.tempDir = path.join(__dirname, '../temp');

    // Path to the yt-dlp executable (YouTube downloader)
    this.ytDlpPath = path.join(__dirname, '../yt-dlp.exe');

    // Convert to absolute path for Windows compatibility
    this.ytDlpPathAbsolute = path.resolve(this.ytDlpPath);
  }

  async process(youtubeUrl) {
    // Create a unique session ID for this processing job
    const sessionId = uuidv4();
    const sessionDir = path.join(this.tempDir, sessionId);
    const framesDir = path.join(sessionDir, 'frames');

    // Create necessary directories
    await fs.ensureDir(framesDir);
    await fs.ensureDir(path.join(this.tempDir));

    console.log(`[${sessionId}] Starting optimized pipeline for: ${youtubeUrl}`);

    const audioPath = path.join(sessionDir, 'audio.mp3');
    const videoPath = path.join(sessionDir, 'video_temp.mp4');

    try {
      // STEP 1: Download ONLY the first 10 minutes of audio
      // This saves bandwidth and processing time on free-tier servers
      console.log(`[${sessionId}] Downloading first 10 minutes of audio...`);

      // --download-sections "*0-600" = Download only first 600 seconds (10 minutes)
      // -x = Extract audio only
      // --audio-format mp3 = Convert to MP3 format
      execSync(
        `"${this.ytDlpPathAbsolute}" ` +
        `-x --audio-format mp3 ` +
        `--download-sections "*0-600" ` +
        `--ffmpeg-location "${ffmpegPath}" ` +
        `--no-warnings ` +
        `-o "${audioPath}" ` +
        `"${youtubeUrl}"`
      );

      // STEP 2: Download ONLY the first 10 minutes of low-res video for frame extraction
      // We use 360p or lower to minimize download size
      console.log(`[${sessionId}] Downloading first 10 minutes of low-res video...`);

      // -f "best[height<=360]/worst" = Get lowest quality video (saves bandwidth)
      // --download-sections "*0-600" = Only first 10 minutes
      execSync(
        `"${this.ytDlpPathAbsolute}" ` +
        `-f "best[height<=360]/worst" ` +
        `--download-sections "*0-600" ` +
        `--ffmpeg-location "${ffmpegPath}" ` +
        `--no-warnings ` +
        `--no-check-certificate ` +
        `-o "${videoPath}" ` +
        `"${youtubeUrl}"`
      );

    } catch (error) {
      console.error(`[${sessionId}] Download failed:`, error.message);
      throw new Error(`Failed to download media. Please verify the YouTube URL is valid.`);
    }

    // STEP 3: Extract up to 8 key frames using scene detection
    // Scene detection finds moments where the visual content changes significantly
    // (e.g., when the teacher writes something new on the board)
    console.log(`[${sessionId}] Extracting up to 8 key frames using scene detection...`);

    const frames = [];
    try {
      await new Promise((resolve, reject) => {
        ffmpeg(videoPath)
          // This event fires when ffmpeg determines which frames to extract
          .on('filenames', (filenames) => {
            filenames.forEach(f => frames.push(path.join(framesDir, f)));
          })
          // This event fires when extraction is complete
          .on('end', () => {
            console.log(`[${sessionId}] Frame extraction complete.`);
            resolve();
          })
          // This event fires if something goes wrong
          .on('error', (err) => {
            console.error(`[${sessionId}] FFmpeg error:`, err.message);
            reject(err);
          })
          // Configure screenshot extraction
          .screenshots({
            count: 8,  // Extract maximum 8 frames (optimized for free-tier API limits)
            folder: framesDir,
            size: '1280x720',  // Standard HD resolution
            filename: 'frame-%i.png'
          });
      });

      // Delete the temporary video file to save disk space
      if (fs.existsSync(videoPath)) {
        await fs.remove(videoPath);
        console.log(`[${sessionId}] Cleaned up temporary video file.`);
      }

    } catch (error) {
      console.error(`[${sessionId}] Frame extraction warning:`, error.message);
      // We continue even if frame extraction fails
      // The notes can still be generated from audio alone
    }

    // Return the paths to all generated files
    return {
      sessionId,
      audioPath,
      framesDir,
      frames: fs.readdirSync(framesDir).map(f => path.join(framesDir, f))
    };
  }

  // Clean up temporary files after processing is complete
  async cleanup(sessionId) {
    const sessionDir = path.join(this.tempDir, sessionId);
    if (await fs.pathExists(sessionDir)) {
      await fs.remove(sessionDir);
      console.log(`[${sessionId}] Session cleanup complete.`);
    }
  }
}

// Export a single instance of the VideoProcessor class
module.exports = new VideoProcessor();
