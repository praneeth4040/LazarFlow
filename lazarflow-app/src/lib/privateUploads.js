import { uuid } from 'expo-modules-core';

// Never derive multipart filenames from local paths or signed URL parameters.
export function imagePart(asset, label) {
    const ext = /\.(jpe?g|png|webp|gif|heic|heif|avif|bmp)$/i.exec(asset.uri.split(/[?#]/)[0])?.[1];
    const subtype = /^image\/(jpe?g|png|webp|gif|heic|heif|avif|bmp)$/i.exec(asset.mimeType)?.[1];
    const format = (subtype || ext || 'jpeg').toLowerCase().replace(/^jpg$/, 'jpeg');
    return { uri: asset.uri, name: `${label}_${uuid.v4()}.${format === 'jpeg' ? 'jpg' : format}`, type: `image/${format}` };
}
