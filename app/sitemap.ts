import type { MetadataRoute } from "next";
import { cacheLife } from "next/cache";
import { API_BASE_URL } from "@/lib/api";
import type { Product, Category } from "@/lib/types";
import { normalizeImageUrl } from "@/lib/utils";

const SITE_URL = (
  process.env.NEXT_PUBLIC_SITE_URL || "https://smart-electric.ir"
)
  .trim()
  .replace(/\/+$/, "");

type SitemapChangeFrequency = NonNullable<
  MetadataRoute.Sitemap[number]["changeFrequency"]
>;

interface StaticRouteConfig {
  path: string;
  changeFrequency: SitemapChangeFrequency;
  priority: number;
}

/**
 * لیست صفحات ثابت و عمومی سایت.
 * در انتهای پروژه هر مسیر عمومی جدیدی که ساخته شد، کافی است به این لیست اضافه شود.
 */
const STATIC_ROUTES: StaticRouteConfig[] = [
  {
    path: "/",
    changeFrequency: "daily",
    priority: 1.0,
  },
  {
    path: "/products",
    changeFrequency: "daily",
    priority: 0.95,
  },
  {
    path: "/offers",
    changeFrequency: "daily",
    priority: 0.9,
  },
  {
    path: "/category",
    changeFrequency: "daily",
    priority: 0.9,
  },
  {
    path: "/contact-us",
    changeFrequency: "monthly",
    priority: 0.7,
  },
];

function getServerApiBases(): string[] {
  const bases: string[] = [];
  const internal = process.env.INTERNAL_API_URL || process.env.BACKEND_URL;
  if (internal) {
    bases.push(internal.trim().replace(/\/+$/, ""));
  }
  if (
    API_BASE_URL.startsWith("http://") ||
    API_BASE_URL.startsWith("https://")
  ) {
    bases.push(API_BASE_URL);
  } else {
    bases.push("http://127.0.0.1:4000");
    bases.push(
      `${SITE_URL}${API_BASE_URL.startsWith("/") ? "" : "/"}${API_BASE_URL}`
    );
  }
  return Array.from(new Set(bases));
}

function toAbsoluteImageUrl(url?: string | null): string | null {
  if (!url || !url.trim()) return null;
  const normalized = normalizeImageUrl(url, "");
  if (
    !normalized ||
    normalized.startsWith("data:") ||
    normalized.startsWith("blob:")
  ) {
    return null;
  }
  const absolute =
    normalized.startsWith("http://") || normalized.startsWith("https://")
      ? normalized
      : `${SITE_URL}${normalized.startsWith("/") ? "" : "/"}${normalized}`;
  try {
    return new URL(absolute).toString();
  } catch {
    return null;
  }
}

async function fetchPublicProducts(): Promise<Product[] | null> {
  for (const base of getServerApiBases()) {
    try {
      const res = await fetch(`${base}/product`, {
        headers: { Accept: "application/json" },
      });
      if (!res.ok) continue;
      const data: unknown = await res.json();
      if (Array.isArray(data)) return data as Product[];
      if (
        data &&
        typeof data === "object" &&
        "items" in data &&
        Array.isArray((data as { items: unknown }).items)
      ) {
        return (data as { items: Product[] }).items;
      }
      return [];
    } catch {
      // ادامه به آدرس بعدی
    }
  }
  return null;
}

async function fetchPublicCategories(): Promise<Category[] | null> {
  const endpoints = ["/categories", "/category"];
  for (const base of getServerApiBases()) {
    for (const endpoint of endpoints) {
      try {
        const res = await fetch(`${base}${endpoint}`, {
          headers: { Accept: "application/json" },
        });
        if (!res.ok) continue;
        const data: unknown = await res.json();
        if (Array.isArray(data)) return data as Category[];
        if (data && typeof data === "object") {
          if (
            "categories" in data &&
            Array.isArray((data as { categories: unknown }).categories)
          ) {
            return (data as { categories: Category[] }).categories;
          }
          if (
            "items" in data &&
            Array.isArray((data as { items: unknown }).items)
          ) {
            return (data as { items: Category[] }).items;
          }
        }
        return [];
      } catch {
        // ادامه به آدرس بعدی
      }
    }
  }
  return null;
}

async function getCachedSitemap(): Promise<MetadataRoute.Sitemap> {
  "use cache";

  const [productsResult, categoriesResult] = await Promise.all([
    fetchPublicProducts(),
    fetchPublicCategories(),
  ]);

  if (productsResult === null || categoriesResult === null) {
    cacheLife("minutes");
  } else {
    cacheLife("hours");
  }

  const products = productsResult ?? [];
  const categories = categoriesResult ?? [];
  const now = new Date();

  const staticEntries: MetadataRoute.Sitemap = STATIC_ROUTES.map((route) => ({
    url: `${SITE_URL}${route.path === "/" ? "" : route.path}`,
    lastModified: now,
    changeFrequency: route.changeFrequency,
    priority: route.priority,
  }));

  const categoryEntries: MetadataRoute.Sitemap = categories
    .filter((cat) => cat.isActive !== false && Boolean(cat.slug))
    .map((cat) => {
      const catImage = toAbsoluteImageUrl(cat.image);
      return {
        url: `${SITE_URL}/category/${encodeURIComponent(cat.slug)}`,
        lastModified: cat.updatedAt ? new Date(cat.updatedAt) : now,
        changeFrequency: "weekly",
        priority: 0.85,
        ...(catImage ? { images: [catImage] } : {}),
      };
    });

  const productEntries: MetadataRoute.Sitemap = products
    .filter(
      (product) =>
        product.isActive !== false && Boolean(product.slug || product.id)
    )
    .map((product) => {
      const productImages = (product.images ?? [])
        .map((img) => toAbsoluteImageUrl(img.url))
        .filter((img): img is string => Boolean(img));

      return {
        url: `${SITE_URL}/product/${encodeURIComponent(String(product.slug || product.id))}`,
        lastModified: product.updatedAt ? new Date(product.updatedAt) : now,
        changeFrequency: "weekly",
        priority: 0.8,
        ...(productImages.length > 0 ? { images: productImages } : {}),
      };
    });

  const seen = new Set<string>();
  return [...staticEntries, ...categoryEntries, ...productEntries].filter(
    (entry) => {
      if (seen.has(entry.url)) return false;
      seen.add(entry.url);
      return true;
    }
  );
}

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  return getCachedSitemap();
}
