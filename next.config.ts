import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  poweredByHeader: false,
  serverExternalPackages: ["pdfjs-dist"],
  cacheComponents: true,
  partialPrefetching: true,
  experimental: {
    serverActions: {
      bodySizeLimit: "120mb"
    },
    // Every app page reads the session, so every page is dynamic - and the
    // client router cache does not keep dynamic routes at all by default
    // (`staleTimes.dynamic` defaults to 0). Every navigation therefore went
    // back to the server, even for a page the user had just looked at.
    // Five minutes matches the `stale` window the cached loaders already
    // advertise, and a server action still expires the entry (`updateTag`).
    staleTimes: {
      dynamic: 300,
      static: 300
    }
  }
};

export default nextConfig;
