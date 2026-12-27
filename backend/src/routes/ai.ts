import { Router, Request, Response } from 'express';
import axios from 'axios';
import { prisma } from '../services/prisma';
import { bytesDe, chaveDe, leituraPrivada } from '../services/documentosPrivados';
import { authenticate, requireAdmin } from '../middleware/auth';

const aiRouter = Router();
// Usa a chave paga da empresa: só o painel.
aiRouter.use(authenticate, requireAdmin);

/** O servidor só baixa imagem do nosso armazenamento. Endereço livre daria acesso à rede interna. */
export function imagemPermitida(valor: string, base = process.env.R2_PUBLIC_URL): boolean {
  try {
    const u = new URL(valor), b = new URL(String(base));
    return u.protocol === 'https:' && u.origin === b.origin && !u.username && !u.password && u.pathname.startsWith(b.pathname.replace(/\/?$/, '/'));
  } catch { return false; }
}

/**
 * POST /api/ai/generate-caption-from-url
 * Downloads an image from R2 URL and generates a caption using Gemini Vision API
 * This avoids CORS issues by handling the download on the backend
 */
aiRouter.post('/generate-caption-from-url', async (req: Request, res: Response) => {
  try {
    const { imageUrl } = req.body;

    if (!imageUrl || typeof imageUrl !== 'string') {
      return res.status(400).json({ error: 'imageUrl is required' });
    }

    if (!imagemPermitida(imageUrl)) {
      return res.status(400).json({ error: 'A imagem precisa estar no armazenamento do sistema.' });
    }

    // Get API key from database
    const config = await prisma.aiChatbotConfig.findFirst();
    const apiKey = config?.provider === 'gemini' ? config.geminiApiKey : config?.perplexityApiKey;

    console.log('[AI] Config found:', !!config);
    console.log('[AI] Provider:', config?.provider);
    console.log('[AI] API Key exists:', !!apiKey);

    if (!apiKey) {
      console.warn('[AI] No API key configured, using fallback');
      return res.json({
        caption: "Tubarão Empréstimos - Crédito Rápido e Fácil 🦈💰"
      });
    }

    // Download image from R2 (no CORS issues on backend)
    console.log('[AI] Downloading image from R2...');
    const chave = leituraPrivada() ? chaveDe(imageUrl) : null, nosso = chave ? await bytesDe(chave) : null;
    const imageResponse = nosso ? { data: nosso.dados, headers: { 'content-type': nosso.tipo } } : await axios.get(imageUrl, {
      responseType: 'arraybuffer',
      timeout: 10000,
      maxRedirects: 0,
      maxContentLength: 20 * 1024 * 1024,
      headers: {
        'User-Agent': 'TubaraoBackend/1.0'
      }
    });

    // Convert to base64
    const base64Image = Buffer.from(imageResponse.data, 'binary').toString('base64');
    const imageSize = Buffer.byteLength(base64Image, 'base64');
    console.log('[AI] Image downloaded and converted to base64');
    console.log('[AI] Image size:', imageSize, 'bytes');
    console.log('[AI] MIME type:', imageResponse.headers['content-type']);

    // Call Gemini Vision API
    const prompt = `
      Atue como um Criador de Conteúdo para Redes Sociais.

      Sua tarefa: Analisar a imagem anexada e criar uma legenda PERFEITA para postar no Status do WhatsApp/Stories.

      1. Identifique o que acontece na imagem (Cenário, Texto, Pessoas, Emoção).
      2. Crie uma frase curta, impactante e criativa sobre ESSE CONTEÚDO.

      Regras:
      - SEJA NATURAL. Não pareça um robô.
      - Use Emojis que combinem com a foto.
      - Se a imagem tiver texto, complemente a mensagem do texto.
      - Se for meme/engraçado, entre na brincadeira.
      - Se for sério/informativo, seja direto e profissional.
      - MÁXIMO 2 linhas.

      Retorne APENAS o texto da legenda.
    `;

    const geminiUrl = `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${apiKey}`;
    console.log('[AI] Calling Gemini API:', geminiUrl.replace(apiKey, 'API_KEY_HIDDEN'));
    console.log('[AI] Image size:', imageSize, 'bytes');
    console.log('[AI] MIME type:', imageResponse.headers['content-type']);

    const geminiResponse = await axios.post(
      geminiUrl,
      {
        contents: [{
          parts: [
            { text: prompt },
            {
              inline_data: {
                mime_type: imageResponse.headers['content-type'] || 'image/jpeg',
                data: base64Image
              }
            }
          ]
        }]
      },
      {
        headers: { 'Content-Type': 'application/json' },
        timeout: 30000
      }
    );

    if (geminiResponse.data.candidates &&
        geminiResponse.data.candidates[0].content &&
        geminiResponse.data.candidates[0].content.parts) {
      const caption = geminiResponse.data.candidates[0].content.parts[0].text.trim();
      console.log('[AI] Caption generated successfully:', caption);
      return res.json({ caption });
    }

    throw new Error('Invalid response from Gemini API');

  } catch (error: any) {
    console.error('[AI] Caption generation failed:', error.response?.status || error.code || error.name);

    // Return fallback caption
    return res.json({
      caption: "Dinheiro rápido no Pix é com a Tubarão Empréstimos! 🦈💸 Chama no direct!"
    });
  }
});

// Temporary endpoint to list available models
aiRouter.get('/list-models', async (req: Request, res: Response) => {
  try {
    const config = await prisma.aiChatbotConfig.findFirst();
    const apiKey = config?.geminiApiKey;

    if (!apiKey) {
      return res.status(400).json({ error: 'No API key configured' });
    }

    const response = await axios.get(`https://generativelanguage.googleapis.com/v1beta/models?key=${apiKey}`);
    const models = response.data.models.filter((m: any) =>
      m.supportedGenerationMethods?.includes('generateContent')
    );

    return res.json({
      models: models.map((m: any) => ({
        name: m.name,
        displayName: m.displayName,
        description: m.description
      }))
    });
  } catch (error: any) {
    console.error('[AI] List models failed:', error.response?.status || error.code || error.name);
    return res.status(500).json({ error: 'Não foi possível consultar os modelos' });
  }
});

export { aiRouter };
