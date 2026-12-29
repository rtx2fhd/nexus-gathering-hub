import { createFileRoute } from "@tanstack/react-router";
import { NexusApp } from "@/nexus/NexusApp";

export const Route = createFileRoute("/_authenticated/app")({
  head: () => ({
    meta: [
      { title: "NEXUS — مساحتك" },
      { name: "description", content: "أصدقاؤك ورسائلك وسيرفراتك ومكالماتك في مكان واحد." },
      { property: "og:title", content: "NEXUS — مساحتك" },
      { property: "og:description", content: "أصدقاؤك ورسائلك وسيرفراتك ومكالماتك في مكان واحد." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: AppPage,
});

function AppPage() {
  const { user } = Route.useRouteContext();
  return <NexusApp key={user.id} me={user.id} email={user.email} />;
}
