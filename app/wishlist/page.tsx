import { getProducts } from "@/lib/catalog";
import WishlistView from "@/components/WishlistView";

export const revalidate = 60;
export const metadata = { title: "Your wishlist" };

export default async function WishlistPage() {
  const products = await getProducts();
  return (
    <>
      <div className="wrap page-head">
        <p className="eyebrow">Saved for later</p>
        <h1 className="display">Your wishlist</h1>
        <p className="lede">Your favorite garments, ready when inspiration strikes.</p>
      </div>
      <section className="wrap section-tight" aria-label="Saved products">
        <WishlistView products={products} />
      </section>
    </>
  );
}
