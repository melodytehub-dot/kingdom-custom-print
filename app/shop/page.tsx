import Link from "next/link";
import Image from "next/image";
import ArrowRight from "@/components/icons/ArrowRight";
import ProductCard from "@/components/ProductCard";
import ProductPhotography from "@/components/ProductPhotography";
import { lowestPrintedUnit, lowestUnitPrice } from "@/lib/pricing";
import ShopTabs, { type ShopTab } from "@/components/ShopTabs";
import ShopFilters from "@/components/ShopFilters";
import { getCategories, getProducts } from "@/lib/catalog";
import { brandForProduct, PRODUCT_BRANDS } from "@/lib/product-brands";

export const revalidate = 60;

export const metadata = {
  title: "Shop apparel and merchandise",
  description:
    "Shop apparel and accessories, including ready-to-wear products and styles you can customize.",
};

const KIND_GROUPS = [
  {
    label: "Tops",
    options: [
      { value: "tee", label: "Short Sleeve Tees" },
      { value: "longsleeve", label: "Long Sleeve Tees" },
      { value: "polo", label: "Polo Shirts" },
    ],
  },
  {
    label: "Fleece",
    options: [
      { value: "hoodie", label: "Hoodies" },
      { value: "crew", label: "Crewnecks" },
      { value: "fleece", label: "Hoodies & Crewnecks" },
    ],
  },
  {
    label: "Accessories",
    options: [
      { value: "cap", label: "Caps" },
      { value: "tote", label: "Totes" },
      { value: "mug", label: "Mugs" },
    ],
  },
];

const VALID_KINDS = new Set(KIND_GROUPS.flatMap((group) => group.options.map((option) => option.value)));
const VALID_SORTS = new Set(["featured", "price-asc", "price-desc", "name"]);

const matchesKind = (product: { kind: string }, kind: string) =>
  kind === "fleece" ? product.kind === "hoodie" || product.kind === "crew" : product.kind === kind;

export default async function ShopPage({
  searchParams,
}: {
  searchParams: Promise<{ category?: string; kind?: string; brand?: string; sort?: string; q?: string }>;
}) {
  const params = await searchParams;
  const [allCategories, allProducts] = await Promise.all([
    getCategories(),
    getProducts(),
  ]);

  const activeCategory = allCategories.some((category) => category.slug === params.category)
    ? (params.category ?? "")
    : "";
  const activeKind = VALID_KINDS.has(params.kind ?? "") ? (params.kind as string) : "";
  const activeBrand = PRODUCT_BRANDS.find((brand) => brand.slug === params.brand)?.slug ?? "";
  const sort = VALID_SORTS.has(params.sort ?? "") ? (params.sort as string) : "featured";
  const query = (params.q ?? "").trim().slice(0, 200);

  let products = allProducts;
  if (query) {
    const words = query.toLowerCase().split(/\s+/);
    products = products.filter((p) =>
      words.every((word) =>
        `${p.name} ${p.styleCode} ${p.blurb} ${p.categoryName} ${p.material} ${brandForProduct(p)?.name ?? ""}`
          .toLowerCase()
          .includes(word)
      )
    );
  }
  if (activeCategory) products = products.filter((p) => p.categorySlug === activeCategory);
  if (activeKind) products = products.filter((p) => matchesKind(p, activeKind));
  if (activeBrand) products = products.filter((p) => brandForProduct(p)?.slug === activeBrand);

  const sortPrice = (product: (typeof allProducts)[number]) =>
    (product.saleMode === "ready-made" ? lowestUnitPrice(product) : lowestPrintedUnit(product)) ?? product.basePrice;
  products = [...products].sort((a, b) => {
    if (sort === "price-asc") return sortPrice(a) - sortPrice(b);
    if (sort === "price-desc") return sortPrice(b) - sortPrice(a);
    if (sort === "name") return a.name.localeCompare(b.name);
    return Number(b.featured) - Number(a.featured) || a.sortOrder - b.sortOrder;
  });

  const buildHref = (overrides: Partial<{ category: string; kind: string; brand: string; sort: string }>) => {
    const next = {
      q: query,
      category: activeCategory,
      kind: activeKind,
      brand: activeBrand,
      sort: sort === "featured" ? "" : sort,
      ...overrides,
    };
    const qs = new URLSearchParams();
    if (next.q) qs.set("q", next.q);
    if (next.category) qs.set("category", next.category);
    if (next.kind) qs.set("kind", next.kind);
    if (next.brand) qs.set("brand", next.brand);
    if (next.sort && next.sort !== "featured") qs.set("sort", next.sort);
    const stringified = qs.toString();
    return stringified ? `/shop?${stringified}` : "/shop";
  };

  const activeCategoryMeta = allCategories.find((category) => category.slug === activeCategory);
  const activeCategoryName = activeCategoryMeta?.name;
  const filtered = Boolean(activeCategory || activeKind || activeBrand || query);


  const eyebrow = query ? "Search results" : activeCategoryName ?? "All Products";
  const heading = query
    ? `Results for “${query}”`
    : activeCategoryName
      ? `Shop ${activeCategoryName}`
      : activeKind ? KIND_GROUPS.flatMap(g => g.options).find(o => o.value === activeKind)?.label : "All Products";
  const intro = query
    ? "Browse the matching products below, or refine the results with the filters."
    : activeCategoryMeta?.description?.trim() ||
      "Shop ready-to-wear styles or choose a blank and make it your own.";

  const tabs: ShopTab[] = [
    {
      key: "all",
      label: "All Products",
      active: !activeCategory,
      href: buildHref({ category: "", kind: "" }),
    },
    ...allCategories.map((category) => ({
      key: category.slug,
      label: category.name,
      active: activeCategory === category.slug,
      href: buildHref({ category: category.slug, kind: "" }),
    })),
  ];

  const collections = [
    ["tee", "T-Shirts"],
    ["fleece", "Hoodies & Sweatshirts"],
    ["cap", "Hats"],
    ["polo", "Polo Shirts"],
    ["longsleeve", "Long Sleeves"],
    ["tote", "Tote Bags"],
    ["mug", "Drinkware"],
  ].flatMap(([kind, label]) => {
    const items = allProducts.filter(p => matchesKind(p, kind));
    if (!items.length) return [];
    const product = items.find(p => p.saleMode !== "ready-made" && p.colors.length) ?? items[0];
    const colors = product.colors.slice().sort((a, b) => {
      const order = ["navy", "royal", "heather-grey", "red", "black"];
      const rank = (slug: string) => (order.indexOf(slug) + 1 || 99);
      return rank(a.slug) - rank(b.slug);
    });
    const photos = colors.length ? colors.slice(0, kind === "tee" ? 3 : 2) : [undefined];
    return [{ kind, label, product, photos, href: buildHref({ kind }) }];
  });
  const browse = !filtered && sort === "featured" && collections.length > 0;

  return (
    <div className="mm-shop-page shop-page" style={{ paddingBottom: "80px" }}>
      <header className="wrap shop-head-wrap">
        {browse ? (
          <>
            <section className="shop-hero" aria-labelledby="shop-title">
              <div className="shop-hero-media" aria-hidden="true">
                <Image
                  src="/img/collections/shirts.jpg"
                  alt=""
                  fill
                  sizes="(max-width: 800px) 100vw, 820px"
                  priority
                />
              </div>
              <div className="shop-hero-copy">
                <h1 id="shop-title">
                  Find Your Next <em>Favorite.</em>
                </h1>
                <p>
                  Custom tees, hoodies, caps and drinkware for your brand, team or event. Ready to
                  wear or made to order.
                </p>
                <div className="shop-hero-actions">
                  <Link href="/customize" className="kcp-button kcp-button-light">
                    Start designing <ArrowRight size={17} />
                  </Link>
                  <a href="#catalog" className="kcp-button kcp-button-glass">
                    Browse all products <ArrowRight size={17} />
                  </a>
                </div>
              </div>
            </section>
            <div className="shop-head shop-directory-head">
              <h2>All Products</h2>
              <details className="shop-by">
                <summary>Shop By</summary>
                <nav aria-label="Shop by style">
                  {collections.map(c => <Link href={c.href} key={c.kind}>{c.label}</Link>)}
                  <a href="#catalog">All products</a>
                </nav>
              </details>
            </div>
            <nav className="shop-directory" aria-label="Product styles">
              {collections.map(({ kind, label, product, photos, href }) => (
                <Link key={kind} href={href}>
                  <span className="shop-directory-art" aria-hidden="true">
                    {photos.map((color, i) => (
                      <span key={color?.slug ?? i}>
                        <ProductPhotography product={product} color={color} decorative isolated priority={kind === "tee"} />
                      </span>
                    ))}
                  </span>
                  <span>{label}</span>
                </Link>
              ))}
            </nav>
          </>
        ) : (
          <div className="shop-head">
            <div className="shop-head-copy">
              <span className="kcp-eyebrow">{eyebrow}</span>
              <h1 className="wrap-anywhere">{heading}</h1>
              <p>{intro}</p>
            </div>
          </div>
        )}
      </header>
      <section id="catalog" className="wrap shop-controls" aria-label="Browse and filter products">
        <ShopTabs tabs={tabs} />
        <div className="shop-tools">
          <p className="shop-results">
            {filtered || sort !== "featured" ? <Link href="/shop" className="shop-clear">Clear filters</Link> : "Shop all styles"}
          </p>
          <ShopFilters
            kind={activeKind}
            brand={activeBrand}
            sort={sort}
            brandOptions={PRODUCT_BRANDS.map((brand) => ({ value: brand.slug, label: brand.name }))}
            kindGroups={KIND_GROUPS}
          />
        </div>
      </section>

      <section className="wrap shop-grid" aria-label="Products">
        {products.length ? (
          <ul className={`mm-product-grid${products.length === 1 ? " is-single" : ""}`}>
            {products.map((p, i) => (
              <li key={p.id}>
                <ProductCard product={p} priority={i < 4} />
              </li>
            ))}
          </ul>
        ) : (
          <div className="state shop-empty">
            <svg className="state-icon" viewBox="0 0 48 48" fill="none" aria-hidden="true">
              <path
                d="M8 14h32l-3 24a4 4 0 0 1-4 3.5H15A4 4 0 0 1 11 38z"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinejoin="round"
              />
              <path d="M17 20v-5a7 7 0 0 1 14 0v5" stroke="currentColor" strokeWidth="2" />
            </svg>
            <h2 className="h3">{query ? "No products match that search" : "No blanks match those filters"}</h2>
            <p>Try a different filter, or browse every product in the shop.</p>
            <Link href="/shop" className="btn">
              View all products
            </Link>
          </div>
        )}
      </section>
    </div>
  );
}
