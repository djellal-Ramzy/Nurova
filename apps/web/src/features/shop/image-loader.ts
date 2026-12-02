import type { ImageLoaderProps } from 'next/image';

/** The optimisation segment of the delivery URLs the API builds. */
const OPTIMISED = '/upload/f_auto,q_auto/';

/**
 * next/image loader for Cloudinary: asks Cloudinary for exactly the width
 * the browser needs (Cloudinary resizes and picks the format). Other
 * addresses are served as they are.
 */
export const cloudinaryLoader = ({ src, width }: Pick<ImageLoaderProps, 'src' | 'width'>): string =>
  src.includes(OPTIMISED) ? src.replace(OPTIMISED, `/upload/f_auto,q_auto,w_${width},c_limit/`) : src;
