'use client';

import Image, { type ImageProps } from 'next/image';
import type { ReactNode } from 'react';
import { cloudinaryLoader } from '../image-loader';

/** next/image served by Cloudinary at the width each screen needs (`src` is the optimised original URL). */
export const CloudImage = ({ alt, ...props }: Omit<ImageProps, 'loader'>): ReactNode => <Image alt={alt} {...props} loader={cloudinaryLoader} />;
