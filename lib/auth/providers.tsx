import type { ComponentType, SVGProps } from "react";

/**
 * OAuth provider registry.
 *
 * Only Discord (`enabled: true`) is active today. Google and Supabase stay in
 * the registry with `enabled: false` so re-enabling either provider later is a
 * single-line toggle.
 */

export type OAuthProviderId = "discord" | "google" | "supabase";

export interface OAuthProvider {
  id: OAuthProviderId;
  label: string;
  description: string;
  href: string;
  enabled: boolean;
  icon: ComponentType<SVGProps<SVGSVGElement>>;
  /** Env vars required when the provider is enabled. */
  envKeys: string[];
}

function DiscordIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" {...props}>
      <path d="M20.32 4.56A19.8 19.8 0 0 0 15.45 3c-.21.38-.45.9-.62 1.31a18.4 18.4 0 0 0-5.65 0A13 13 0 0 0 8.54 3a19.7 19.7 0 0 0-4.87 1.56C.55 9.15-.3 13.6.12 17.99a19.9 19.9 0 0 0 6 3.01c.48-.65.91-1.34 1.28-2.06-.7-.26-1.38-.58-2.01-.96.17-.12.33-.25.49-.38a14.2 14.2 0 0 0 12.24 0c.16.14.32.26.49.38-.64.38-1.32.7-2.02.96.37.72.8 1.41 1.28 2.06a19.8 19.8 0 0 0 6-3.01c.5-5.09-.85-9.5-3.55-13.43ZM8.02 15.28c-1.18 0-2.15-1.08-2.15-2.4 0-1.33.95-2.41 2.15-2.41s2.17 1.09 2.15 2.4c0 1.33-.95 2.41-2.15 2.41Zm7.96 0c-1.18 0-2.15-1.08-2.15-2.4 0-1.33.95-2.41 2.15-2.41s2.17 1.09 2.15 2.4c0 1.33-.95 2.41-2.15 2.41Z" />
    </svg>
  );
}

function GoogleIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" {...props}>
      <path d="M12.24 10.29v3.72h5.2a4.6 4.6 0 0 1-1.96 2.94l3.17 2.46c1.85-1.7 2.91-4.21 2.91-7.19 0-.7-.06-1.37-.18-2.02h-9.14Z" />
      <path d="M12 22c2.64 0 4.85-.87 6.46-2.37l-3.16-2.45c-.88.59-2 1.32-6.3 1.32-2.6 0-4.8-1.75-5.6-4.16l-3.26 2.52A10 10 0 0 0 12 22Z" />
      <path d="M6.4 14.34a5.9 5.9 0 0 1 0-3.83L3.14 7.99a9.98 9.98 0 0 0 0 9.01l3.26-2.66Z" />
      <path d="M12 5.36c1.44 0 2.73.5 3.75 1.47l2.8-2.8A9.94 9.94 0 0 0 12 2a10 10 0 0 0-8.86 5.01l3.26 2.53C7.2 7.1 9.4 5.36 12 5.36Z" />
    </svg>
  );
}

function SupabaseIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" {...props}>
      <path d="M13.2 2.1c.35-.44 1.06-.19 1.06.37v7.13h6.5c.53 0 .8.63.44 1.01l-9.4 9.9c-.35.44-1.06.19-1.06-.37v-7.13h-6.5c-.53 0-.8-.63-.44-1.01l9.4-9.9Z" />
    </svg>
  );
}

export const OAUTH_PROVIDERS: OAuthProvider[] = [
  {
    id: "discord",
    label: "Discord",
    description: "Order updates and delivery land straight in your DMs.",
    href: "/api/auth/discord",
    enabled: true,
    icon: DiscordIcon,
    envKeys: ["DISCORD_CLIENT_ID", "DISCORD_CLIENT_SECRET", "DISCORD_REDIRECT_URI"],
  },
  {
    id: "google",
    label: "Google",
    description: "One-tap sign in with the account you already use.",
    href: "/api/auth/google",
    enabled: false,
    icon: GoogleIcon,
    envKeys: ["AUTH_GOOGLE_ID", "AUTH_GOOGLE_SECRET"],
  },
  {
    id: "supabase",
    label: "Supabase",
    description: "Hosted identity with email magic links and OAuth combined.",
    href: "/api/auth/supabase",
    enabled: false,
    icon: SupabaseIcon,
    envKeys: ["NEXT_PUBLIC_SUPABASE_URL", "NEXT_PUBLIC_SUPABASE_ANON_KEY"],
  },
];

export const ACTIVE_OAUTH_PROVIDERS = OAUTH_PROVIDERS.filter((provider) => provider.enabled);

export const AUTH_CALLBACK_PATH = "/api/auth/discord/callback";
