const { execSync } = require('child_process');
const path = require('path');
const fs = require('fs-extra');

class DiagramGenerator {
    async generate(diagrams, sessionId) {
        // Graceful handling if no diagrams
        if (!diagrams || diagrams.length === 0) {
            console.log('No diagrams to generate.');
            return [];
        }

        const diagramsDir = path.join(__dirname, `../temp/${sessionId}/diagrams`);
        await fs.ensureDir(diagramsDir);

        const processedDiagrams = [];

        // Limit to 3 diagrams max for free-tier performance
        const diagramsToProcess = diagrams.slice(0, 3);
        console.log(`Generating ${diagramsToProcess.length} diagrams...`);

        for (let i = 0; i < diagramsToProcess.length; i++) {
            const diagram = diagramsToProcess[i];

            try {
                const inputPath = path.join(diagramsDir, `${diagram.id}.mmd`);
                const outputPath = path.join(diagramsDir, `${diagram.id}.svg`);

                // Validate mermaid code exists
                if (!diagram.mermaidCode || diagram.mermaidCode.trim().length === 0) {
                    console.warn(`Diagram ${diagram.id} has no mermaid code, skipping...`);
                    continue;
                }

                // Write mermaid code to temp file
                await fs.writeFile(inputPath, diagram.mermaidCode);

                console.log(`Generating diagram ${i + 1}/${diagramsToProcess.length}: ${diagram.id}`);

                // Run mermaid-cli with timeout protection
                try {
                    execSync(
                        `npx mmdc -i "${inputPath}" -o "${outputPath}" -b transparent`,
                        { timeout: 15000 } // 15 second timeout per diagram
                    );

                    // Verify SVG was created
                    if (fs.existsSync(outputPath)) {
                        const svgContent = await fs.readFile(outputPath, 'utf8');

                        processedDiagrams.push({
                            ...diagram,
                            svgPath: outputPath,
                            svgContent: svgContent
                        });

                        console.log(`Diagram ${diagram.id} generated successfully.`);
                    } else {
                        console.warn(`Diagram ${diagram.id} output file not created.`);
                    }

                } catch (execError) {
                    console.error(`Mermaid CLI failed for diagram ${diagram.id}:`, execError.message);
                    // Continue with other diagrams
                }

            } catch (error) {
                console.error(`Failed to process diagram ${diagram.id}:`, error.message);
                // Continue with other diagrams even if one fails
            }
        }

        console.log(`Successfully generated ${processedDiagrams.length} out of ${diagramsToProcess.length} diagrams.`);
        return processedDiagrams;
    }
}

module.exports = new DiagramGenerator();
