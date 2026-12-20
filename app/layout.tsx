import type { Metadata, Viewport } from "next";
import {
  Anton,
  Outfit,
  Inter,
  Figtree,
} from "next/font/google";
import "./globals.css";
import "./site.css";
import "./home.css";
import "./shop/shop.css";
import "./product/product.css";
import "./customize/rot.css";
import "./cart/cart.css";
import "./admin/admin.css";
import "./builder.css";
import "./content.css";
import "./minimog.css";
import "./refinements.css";
import "./skeleton.css";
import "./kingdom-design.css";
import "./promo-popup.css";
import { CartProvider } from "@/lib/cart-context";
import { DEFAULT_SETTINGS, getCategories, getSettings } from "@/lib/catalog";
import Header from "@/components/Header";
import Footer from "@/components/Footer";
import { WishlistProvider } from "@/lib/wishlist-context";
import { ToastProvider } from "@/lib/toast-context";
import MobileTabBar from "@/components/MobileTabBar";
import PageTransition from "@/components/PageTransition";
import StorefrontChrome from "@/components/StorefrontChrome";
import PromoPopup from "@/components/PromoPopup";

// Primary display font for headings and emphasis
const anton = Anton({
  subsets: ["latin"],
  weight: "400",
  display: "swap",
  variable: "--font-anton",
});

// Modern body font for readability
const outfit = Outfit({
  subsets: ["latin"],
  display: "swap",
  variable: "--font-outfit",
});

// Fallback system font for maximum compatibility
const inter = Inter({
  subsets: ["latin"],
  display: "swap",
  variable: "--font-inter",
});

const figtree = Figtree({ subsets: ["latin"], display: "swap", variable: "--font-figtree" });

const FONT_VARS = [
  anton.variable,
  outfit.variable,
  inter.variable,
  figtree.variable,
].join(" ");

const siteUrl = process.env.NEXT_PUBLIC_SITE_URL || (process.env.NODE_ENV === "production" ? "https://kingdomcustomprint.com" : "http://localhost:3000");

export const metadata: Metadata = {
  metadataBase: new URL(siteUrl),
  title: {
    default: "Custom T-Shirts, Hoodies & Apparel | Kingdom Custom Print",
    template: "%s | Kingdom Custom Print",
  },
  description:
    "Create custom t-shirts, hoodies, polos and team apparel online. Upload your artwork or use our design studio to personalize garments, then order with Kingdom Custom Print.",
  alternates: { canonical: "/" },
  openGraph: {
    type: "website",
    siteName: "Kingdom Custom Print",
    url: siteUrl,
    title: "Custom T-Shirts, Hoodies & Apparel | Kingdom Custom Print",
    description:
      "Create custom t-shirts, hoodies, polos and team apparel online with the Kingdom Custom Print design studio.",
  },
  twitter: {
    card: "summary_large_image",
  },
  robots: { index: true, follow: true },
};

export const viewport: Viewport = {
  themeColor: "#ffffff",
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
};

export default async function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const [categories, settings] = await Promise.all([
    getCategories().catch(() => []),
    getSettings().catch(() => DEFAULT_SETTINGS),
  ]);

  return (
    <html lang="en" className={FONT_VARS} data-scroll-behavior="smooth">
      <body>
        <a className="skip-link" href="#main">
          Skip to content
        </a>
        <ToastProvider>
          <CartProvider>
            <WishlistProvider>
            <StorefrontChrome><Header categories={categories} announcement={settings.announcement} announcementLink={settings.announcementLink} logo={settings.siteLogo} /></StorefrontChrome>
            <main id="main"><PageTransition>{children}</PageTransition></main>
            <StorefrontChrome><Footer /></StorefrontChrome>
            <MobileTabBar />
            <PromoPopup settings={settings.promoPopup} />
            </WishlistProvider>
          </CartProvider>
        </ToastProvider>
      </body>
    </html>
  );
}
