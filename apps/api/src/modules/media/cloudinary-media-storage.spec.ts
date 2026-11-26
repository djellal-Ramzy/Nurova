import { HttpStatus } from '@nestjs/common';
import { CloudinaryMediaStorage, signParams } from './cloudinary-media-storage.js';
import { MediaStorageError } from './media-storage.js';

const CONFIG = { cloudName: 'demo', apiKey: '1234567890', apiSecret: 'super-secret-value', folder: 'nuvora' };
const NOW_SECONDS = 1_764_000_000;
const MS_PER_SECOND = 1_000;
const IMAGE_BYTES = 245_312;
const IMAGE_WIDTH = 1_600;
const IMAGE_HEIGHT = 1_200;
const VIDEO_SECONDS = 12.48;
const DELIVERY_WIDTH = 800;
/** The timestamp of Cloudinary's documented signature example. */
const DOCUMENTED_TIMESTAMP = 1_315_060_510;

type Call = { url: string; init: RequestInit };

const fakeFetch = (respond: (call: Call) => Response) => {
  const calls: Call[] = [];
  const impl = async (input: string | URL | Request, init: RequestInit = {}): Promise<Response> => {
    const call = { url: input instanceof Request ? input.url : input.toString(), init };
    calls.push(call);
    return respond(call);
  };
  return { calls, impl: impl as typeof fetch };
};

const json = (body: unknown, status: number = HttpStatus.OK): Response => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

const storage = (fetchImpl: typeof fetch = fakeFetch(() => json({})).impl) =>
  new CloudinaryMediaStorage(CONFIG, fetchImpl, () => NOW_SECONDS * MS_PER_SECOND);

describe('CloudinaryMediaStorage', () => {
  it('signs parameters exactly like Cloudinary’s documented example', () => {
    // https://cloudinary.com/documentation/authentication_signatures
    const signature = signParams({ timestamp: DOCUMENTED_TIMESTAMP, public_id: 'sample_image', eager: 'w_400,h_300,c_pad|w_260,h_200,c_crop' }, 'abcd');
    expect(signature).toBe('bfd09f95f331f558cbd1320e67aa8d488770583e');
  });

  it('signs an upload into our folder with the allowed formats, never exposing the secret', () => {
    const signed = storage().signUpload('image', 'f3a1c2');
    expect(signed).toMatchObject({
      cloudName: 'demo',
      apiKey: '1234567890',
      resourceType: 'image',
      uploadUrl: 'https://api.cloudinary.com/v1_1/demo/image/upload',
      params: { public_id: 'nuvora/f3a1c2', timestamp: NOW_SECONDS, allowed_formats: 'jpg,jpeg,png,webp,avif' },
    });
    expect(signed.signature).toBe(signParams(signed.params, CONFIG.apiSecret));
    expect(JSON.stringify(signed)).not.toContain(CONFIG.apiSecret);
  });

  it('builds optimised delivery URLs and video posters', () => {
    const media = storage();
    expect(media.deliveryUrl('image', 'nuvora/abc', DELIVERY_WIDTH)).toBe(
      `https://res.cloudinary.com/demo/image/upload/f_auto,q_auto,w_${DELIVERY_WIDTH},c_limit/nuvora/abc`,
    );
    expect(media.deliveryUrl('video', 'nuvora/clip')).toBe('https://res.cloudinary.com/demo/video/upload/f_auto,q_auto/nuvora/clip');
    expect(media.posterUrl('nuvora/clip', DELIVERY_WIDTH)).toBe(
      `https://res.cloudinary.com/demo/video/upload/so_0,f_auto,q_auto,w_${DELIVERY_WIDTH},c_limit/nuvora/clip.jpg`,
    );
  });

  it('looks a resource up with the admin API and maps its fields', async () => {
    const fake = fakeFetch(() =>
      json({ public_id: 'nuvora/abc', resource_type: 'image', format: 'webp', bytes: IMAGE_BYTES, width: IMAGE_WIDTH, height: IMAGE_HEIGHT, secure_url: 'https://res.cloudinary.com/demo/image/upload/v1/nuvora/abc.webp' }),
    );
    const found = await storage(fake.impl).lookup('image', 'nuvora/abc');
    expect(found).toEqual({
      publicId: 'nuvora/abc',
      kind: 'image',
      format: 'webp',
      bytes: IMAGE_BYTES,
      width: IMAGE_WIDTH,
      height: IMAGE_HEIGHT,
      durationSeconds: null,
      secureUrl: 'https://res.cloudinary.com/demo/image/upload/v1/nuvora/abc.webp',
    });
    expect(fake.calls[0].url).toBe('https://api.cloudinary.com/v1_1/demo/resources/image/upload/nuvora%2Fabc');
    const expectedAuth = `Basic ${Buffer.from(`${CONFIG.apiKey}:${CONFIG.apiSecret}`).toString('base64')}`;
    expect(new Headers(fake.calls[0].init.headers).get('authorization')).toBe(expectedAuth);
  });

  it('reports video duration and an unknown resource as null', async () => {
    const video = fakeFetch(() => json({ public_id: 'nuvora/v', resource_type: 'video', format: 'mp4', bytes: 1, width: 1, height: 1, duration: VIDEO_SECONDS, secure_url: 'https://x' }));
    expect(await storage(video.impl).lookup('video', 'nuvora/v')).toMatchObject({ kind: 'video', durationSeconds: VIDEO_SECONDS });
    const missing = fakeFetch(() => json({ error: { message: 'Resource not found' } }, HttpStatus.NOT_FOUND));
    expect(await storage(missing.impl).lookup('image', 'nuvora/none')).toBeNull();
  });

  it('destroys with a signed request', async () => {
    const fake = fakeFetch(() => json({ result: 'ok' }));
    await storage(fake.impl).destroy('video', 'nuvora/v');
    expect(fake.calls[0].url).toBe('https://api.cloudinary.com/v1_1/demo/video/destroy');
    const body = new URLSearchParams(typeof fake.calls[0].init.body === 'string' ? fake.calls[0].init.body : '');
    expect(body.get('public_id')).toBe('nuvora/v');
    expect(body.get('signature')).toBe(signParams({ public_id: 'nuvora/v', timestamp: NOW_SECONDS }, CONFIG.apiSecret));
    expect(body.get('api_secret')).toBeNull();
  });

  it('never puts the secret in an error', async () => {
    const failing = fakeFetch(() => json({ error: { message: `bad credentials ${CONFIG.apiSecret}` } }, HttpStatus.INTERNAL_SERVER_ERROR));
    const error = await storage(failing.impl).lookup('image', 'nuvora/abc').catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(MediaStorageError);
    expect(String(error instanceof Error ? error.message : error)).not.toContain(CONFIG.apiSecret);

    const unreachable = storage(async () => {
      throw new Error(`socket closed for ${CONFIG.apiSecret}`);
    });
    const network = await unreachable.destroy('image', 'nuvora/abc').catch((caught: unknown) => caught);
    expect(network).toBeInstanceOf(MediaStorageError);
    expect(network instanceof Error ? network.message : '').not.toContain(CONFIG.apiSecret);
  });
});
