import type { MetadataRoute } from "next";

const BASE_URL = process.env.AUTH_URL ?? "http://localhost:3000";

export default function robots(): MetadataRoute.Robots {
  return {
    rules: [
      {
        userAgent: "*",
        allow: "/",
        disallow: ["/admin/", "/api/", "/go/", "/login/", "/login", "/szukaj"],
      },
    ],
    sitemap: `${BASE_URL}/sitemap.xml`,
  };
}
