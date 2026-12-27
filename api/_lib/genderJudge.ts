import sharp from 'sharp';

// Guesses which photo library to show from the selfie, using TypeSafe's Jev.
// Image input is opt-in and still experimental on their side, so every failure
// here means "unknown", which shows the whole library.
const JEV_URL = 'https://api.typesafe.ai/v1/systemone';
const JEV_MODEL = 'jev-1.14.0';
const MIN_CONFIDENCE = 0.7;
const TIMEOUT_MS = 8000;
const MIN_SIDE = 280;

export type Gender = 'female' | 'male';

export async function detectGender(imageUrl: string): Promise<Gender | null> {
  const apiKey = process.env.JEV_API_KEY;
  if (!apiKey) {
    console.warn('JEV_API_KEY not set, skipping gender detection');
    return null;
  }

  const signal = AbortSignal.timeout(TIMEOUT_MS);
  const source = await fetch(imageUrl, { signal });
  if (!source.ok) throw new Error(`selfie download failed: ${source.status}`);

  // Jev ignores EXIF orientation and rejects (rather than resizes) images
  // outside 280-1568px per side, so both are handled here.
  const { data, info } = await sharp(Buffer.from(await source.arrayBuffer()))
    .rotate()
    .resize(1024, 1024, { fit: 'inside', withoutEnlargement: true })
    .png()
    .toBuffer({ resolveWithObject: true });
  // Pad small or very narrow photos up to the minimum rather than cropping.
  const padX = Math.max(0, MIN_SIDE - info.width);
  const padY = Math.max(0, MIN_SIDE - info.height);
  const jpeg = await sharp(data)
    .extend({ right: padX, bottom: padY, background: '#000' })
    .jpeg({ quality: 85 })
    .toBuffer();

  const response = await fetch(JEV_URL, {
    method: 'POST',
    signal,
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
      'TypeSafe-Danger-Zone-Images': 'true',
    },
    body: JSON.stringify({
      model: JEV_MODEL,
      state: { selfie: 'selfie-image' },
      assets: { 'selfie-image': { type: 'image', format: 'jpg', data_base64: jpeg.toString('base64') } },
      questions: {
        presentation: {
          type: 'choice',
          instructions: 'How does the main person in `selfie` present?',
          criteria: {
            female: 'Presents as a woman.',
            male: 'Presents as a man.',
            unsure: 'It is not clear, or no person is visible.',
          },
        },
      },
    }),
  });
  if (!response.ok) throw new Error(`Jev request failed: ${response.status} ${(await response.text()).slice(0, 200)}`);

  const { answers } = (await response.json()) as { answers: { presentation: { choice: string; confidence: number } } };
  const { choice, confidence } = answers.presentation;
  return (choice === 'female' || choice === 'male') && confidence >= MIN_CONFIDENCE ? choice : null;
}
