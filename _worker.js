const HF_TOKEN = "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";
const SPACE_URL = "https://akjava-flux1-schnell-img2img.hf.space";

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (url.pathname === '/api/generate' && request.method === 'POST') {
      try {
        const body = await request.json();
        const roomBase64 = body.inputs;
        const prompt = body.parameters?.prompt ||
          "Add beautiful modern furniture naturally into this room. Keep the walls, floor, ceiling, and lighting exactly the same. Photorealistic interior design.";

        const dataUrl = `data:image/jpeg;base64,${roomBase64}`;

        const authHeaders = {
          "Authorization": `Bearer ${HF_TOKEN}`,
          "HF-Token": HF_TOKEN,
          "Content-Type": "application/json"
        };

        // Step 1: Submit generation job
        const submitRes = await fetch(
          `${SPACE_URL}/gradio_api/call/process_images`,
          {
            method: "POST",
            headers: authHeaders,
            body: JSON.stringify({
              data: [
                { url: dataUrl },  // image as data URL
                prompt,            // text prompt
                0.65,              // strength (0–0.75, lower = keeps more of original)
                42,                // seed
                4                  // inference steps (FLUX schnell is fast at 4)
              ]
            })
          }
        );

        if (!submitRes.ok) {
          const err = await submitRes.text();
          throw new Error(`Submit failed (${submitRes.status}): ${err}`);
        }

        const { event_id } = await submitRes.json();
        if (!event_id) throw new Error("No event_id returned from space");

        // Step 2: Read SSE result (buffered — generation takes ~10–12s)
        const streamRes = await fetch(
          `${SPACE_URL}/gradio_api/call/process_images/${event_id}`,
          { headers: authHeaders }
        );

        if (!streamRes.ok) {
          throw new Error(`Stream failed (${streamRes.status})`);
        }

        const rawText = await streamRes.text();

        // Parse SSE for "event: complete" then "data: [...]"
        const lines = rawText.split('\n');
        let resultImageUrl = null;

        for (let i = 0; i < lines.length; i++) {
          if (lines[i].trim() === 'event: complete') {
            const dataLine = lines[i + 1] || '';
            if (dataLine.startsWith('data:')) {
              const arr = JSON.parse(dataLine.slice(5).trim());
              const imgObj = Array.isArray(arr) ? arr[0] : null;
              if (imgObj && imgObj.url) {
                resultImageUrl = imgObj.url;
              }
            }
            break;
          }
          if (lines[i].trim() === 'event: error') {
            const dataLine = lines[i + 1] || '';
            throw new Error(`Space error: ${dataLine}`);
          }
        }

        if (!resultImageUrl) {
          throw new Error(`Could not find image URL in response. Raw: ${rawText.slice(0, 300)}`);
        }

        // Step 3: Fetch the actual image from the space
        const imgRes = await fetch(resultImageUrl, { headers: { "HF-Token": HF_TOKEN } });
        if (!imgRes.ok) {
          throw new Error(`Failed to fetch result image (${imgRes.status})`);
        }

        const imageBuffer = await imgRes.arrayBuffer();

        return new Response(imageBuffer, {
          status: 200,
          headers: {
            'Content-Type': 'image/png',
            'Access-Control-Allow-Origin': '*'
          }
        });

      } catch (err) {
        return new Response(JSON.stringify({ error: err.message }), {
          status: 500,
          headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' }
        });
      }
    }

    return env.ASSETS.fetch(request);
  }
};
