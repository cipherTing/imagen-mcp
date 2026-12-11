import { McpServer } from '@modelcontextprotocol/server';
import { OpenAIImagesClient } from './client.js';
import type { ImagenConfig } from './config.js';
import {
  createEditImageInputSchema,
  createGenerateImageInputSchema,
  imageToolOutputSchema,
} from './schemas.js';
import { handleEditImage, handleGenerateImage } from './tools.js';

export const SERVER_NAME = 'imagen-mcp';
export const SERVER_VERSION = '0.1.0';

const IMAGE_TOOL_ANNOTATIONS = {
  readOnlyHint: false,
  destructiveHint: false,
  idempotentHint: false,
  openWorldHint: true,
} as const;

export function createImagenServer(
  config: ImagenConfig,
  client: OpenAIImagesClient = new OpenAIImagesClient(config),
): McpServer {
  const server = new McpServer({
    name: SERVER_NAME,
    version: SERVER_VERSION,
  });

  const featureOptions = { enableExtendedFormats: config.enableExtendedFormats };

  server.registerTool(
    'generate_image',
    {
      title: 'Generate Image',
      description:
        'Generate one or more images from a text prompt via an OpenAI-compatible /images/generations endpoint and save them to output_dir with auto-generated filenames. Returns a JSON array of absolute file paths to the saved image(s) (for example, ["/path/to/imagen-20261211-103000-a1b2c3.png"]).',
      inputSchema: createGenerateImageInputSchema(featureOptions),
      outputSchema: imageToolOutputSchema,
      annotations: IMAGE_TOOL_ANNOTATIONS,
    },
    async (args, ctx) => handleGenerateImage(client, args, featureOptions, ctx.mcpReq.signal),
  );

  server.registerTool(
    'edit_image',
    {
      title: 'Edit Image',
      description:
        'Edit, restyle, or compose one or more existing images (with an optional PNG alpha mask or markup overlay) via an OpenAI-compatible /images/edits endpoint and save the result(s) to output_dir with auto-generated filenames. Returns a JSON array of absolute file paths to the saved image(s) (for example, ["/path/to/imagen-20261211-103000-a1b2c3.png"]).',
      inputSchema: createEditImageInputSchema(featureOptions),
      outputSchema: imageToolOutputSchema,
      annotations: IMAGE_TOOL_ANNOTATIONS,
    },
    async (args, ctx) => handleEditImage(client, args, featureOptions, ctx.mcpReq.signal),
  );

  return server;
}
