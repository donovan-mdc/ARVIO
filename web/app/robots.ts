import type { MetadataRoute } from "next";

// Plain static file; also required by the TV-only static export.
export const dynamic = "force-static";

export default function robots(): MetadataRoute.Robots {
  return {
    rules: {
      userAgent: "*",
      allow: "/"
    }
  };
}
