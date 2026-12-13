import type { Metadata, Viewport } from "next";
import { connection } from "next/server";
import { inter } from "@/lib/fonts";
import { AppShell } from "@/components/app-shell";
import { RouteProgressHost } from "@/components/route-progress-host";
import { ThemeProvider } from "@/components/theme-provider";
import { I18nProvider } from "@/components/i18n-provider";
import { getLocale, getT } from "@/lib/i18n/server";
import { FontApplier } from "@/components/font-applier";
import { readFollowupsEnabled } from "@/lib/followups-server";
import { getServerUser, runWithServerUser } from "@/lib/user-context";
import "./globals.css";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return {
    title: t("career-ops - official web experience"),
    description: t("The official, local-first web experience for career-ops."),

    appleWebApp: { capable: true, statusBarStyle: "black-translucent", title: "career-ops" },
  };
}

export const viewport: Viewport = {

  viewportFit: "cover",

  themeColor: "#fafafa",
};

const THEME_SCRIPT = `(function(){try{var t=localStorage.getItem('career-ops:theme');var d=t==='dark';if(d)document.documentElement.classList.add('dark');var m=document.querySelector('meta[name="theme-color"]');if(!m){m=document.createElement('meta');m.setAttribute('name','theme-color');document.head.appendChild(m);}m.setAttribute('content',d?'#09090b':'#fafafa');}catch(e){}})();`;

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  await connection();
  return runWithServerUser(async () => {
    const serverUser = await getServerUser();
    const clientUser = serverUser
      ? {
          username: serverUser.username,
          displayName: serverUser.displayName,
          role: serverUser.role,
          roleName: serverUser.roleName,
          permissions: serverUser.permissions,
        }
      : null;
    const followupsEnabled = readFollowupsEnabled();
    const locale = await getLocale();
  return (
    <html
      lang={locale}
      suppressHydrationWarning
      className={inter.variable}
    >
      <body className="font-sans antialiased">
        <script dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} />
        <RouteProgressHost />
        <FontApplier />
        <I18nProvider initialLocale={locale}>
          <ThemeProvider>
            <AppShell followupsEnabled={followupsEnabled} currentUser={clientUser}>{children}</AppShell>
          </ThemeProvider>
        </I18nProvider>
      </body>
    </html>
  );
  });
}
