/** @type {import('next').NextConfig} */
export default {
  reactStrictMode: true,
  async headers() {
    return ["/share", "/api/share"].map(source => ({
      source,
      headers: [
        { key: "Cache-Control", value: "no-store" },
        { key: "Referrer-Policy", value: "no-referrer" },
        { key: "X-Robots-Tag", value: "noindex, nofollow" },
      ],
    }));
  },
};
