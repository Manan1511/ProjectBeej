// Netlify Image CDN answers /_next/image with `max-age=0, must-revalidate`, and netlify.toml
// header rules cannot override that for rewritten paths. Without a browser cache lifetime every
// navigation re-requests each banner image over the network, so photos pop in after the page paints.
// Source filenames are not content-hashed, so keep a day of freshness and revalidate in the background.
export const IMAGE_CACHE_CONTROL = "public, max-age=86400, stale-while-revalidate=604800";

export default async function imageCache(_request: Request, context: { next: () => Promise<Response> }) {
  const response = await context.next();
  if (response.status === 200 || response.status === 304) {
    response.headers.set("Cache-Control", IMAGE_CACHE_CONTROL);
  }
  return response;
}

export const config = { path: "/_next/image" };
