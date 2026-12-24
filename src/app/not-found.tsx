import Link from "next/link";
import { PageHero } from "@/components/site/PageHero";

export default function NotFound() {
  return (
    <PageHero eyebrow="404" title="No bird came back from here." lede="This page does not exist.">
      <Link href="/" className="pg-btn">Go to the home page</Link>
    </PageHero>
  );
}
