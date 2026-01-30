const puppeteer = require('puppeteer');
const fs = require('fs-extra');
const path = require('path');
const handlebars = require('handlebars');

// Register handlebars helpers
handlebars.registerHelper('eq', (a, b) => a === b);

class PDFGenerator {
    async generate(data, sessionId) {
        let browser = null;

        try {
            // Validate input data
            if (!data || !data.sections || data.sections.length === 0) {
                throw new Error('Invalid notes data structure');
            }

            const templatePath = path.join(__dirname, '../templates/notes-template.html');

            // Check if template exists
            if (!fs.existsSync(templatePath)) {
                throw new Error('PDF template file not found');
            }

            const templateHtml = await fs.readFile(templatePath, 'utf8');

            // Compile template with error handling
            let html;
            try {
                const template = handlebars.compile(templateHtml);
                html = template(data);
            } catch (templateError) {
                console.error('Template compilation error:', templateError.message);
                throw new Error('Failed to compile PDF template');
            }

            console.log('Launching headless browser for PDF generation...');

            // Launch Puppeteer with optimized settings for free-tier
            browser = await puppeteer.launch({
                headless: "new",
                args: [
                    '--no-sandbox',
                    '--disable-setuid-sandbox',
                    '--disable-dev-shm-usage',  // Overcome limited resource problems
                    '--disable-gpu',
                    '--no-first-run',
                    '--no-zygote',
                    '--single-process'  // Critical for free-tier servers
                ],
                timeout: 30000  // 30 second timeout
            });

            const page = await browser.newPage();

            // Set viewport for consistent rendering
            await page.setViewport({ width: 1200, height: 1600 });

            // Load HTML with timeout
            await page.setContent(html, {
                waitUntil: 'networkidle0',
                timeout: 20000
            });

            const pdfPath = path.join(__dirname, `../temp/${sessionId}/notes.pdf`);
            await fs.ensureDir(path.dirname(pdfPath));

            console.log('Rendering PDF...');

            // Generate PDF with optimized settings
            await page.pdf({
                path: pdfPath,
                format: 'A4',
                printBackground: true,
                margin: {
                    top: '20px',
                    bottom: '20px',
                    left: '20px',
                    right: '20px'
                },
                timeout: 30000  // 30 second timeout for PDF generation
            });

            console.log(`PDF generated successfully: ${pdfPath}`);

            await browser.close();
            return pdfPath;

        } catch (error) {
            console.error('PDF generation error:', error.message);

            // Ensure browser is closed even on error
            if (browser) {
                try {
                    await browser.close();
                } catch (closeError) {
                    console.error('Error closing browser:', closeError.message);
                }
            }

            throw new Error(`PDF generation failed: ${error.message}`);
        }
    }
}

module.exports = new PDFGenerator();
