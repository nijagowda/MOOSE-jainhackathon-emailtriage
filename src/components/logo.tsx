import Image from "next/image";
import Link from "next/link";
import wordmark from "../../public/brand/resolveiq-logo.png";
import { cn } from "@/lib/format";

/** ResolveIQ logo (public/brand/resolveiq-logo.png, cropped from ResolveIQ-logo-transparent.png). Links home. */
export function Logo({ small, subtitle, href = "/" }: { small?: boolean; subtitle?: string; href?: string }) {
  return (
    <Link href={href} className="flex flex-col justify-center" aria-label="ResolveIQ home">
      <Image src={wordmark} alt="ResolveIQ" loading="eager" className={cn("w-auto", small ? "h-5" : subtitle ? "h-[22px]" : "h-7")} />
      {subtitle && <span className="mt-0.5 block text-[11px] leading-tight text-gray-500">{subtitle}</span>}
    </Link>
  );
}
