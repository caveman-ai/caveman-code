// Open-source credits & third-party acknowledgments. Opened from Settings > General,
// ⌘K, and Help > Open-Source Credits (apps/desktop/src/main.ts dispatches OPEN_EVENT).
import { Button } from "@caveman-app/ui/components/button";
import { clickOrigin } from "@caveman-app/ui/components/dialog";
import { Icon, ArrowUpRight01Icon } from "@caveman-app/ui/icons/huge";
import { modalMotion, overlayMotion } from "@caveman-app/ui/motion";
import * as Dialog from "@radix-ui/react-dialog";
import { useEffect, useState } from "react";
import { useLocation, useNavigate } from "react-router";

export const OPEN_SOURCE_CREDITS_EVENT = "caveman:open-source-credits";

/** Opens the Open-source credits dialog from anywhere (Settings, ⌘K, Help menu). */
export const showOpenSourceCredits = () =>
  window.dispatchEvent(new Event(OPEN_SOURCE_CREDITS_EVENT));

export interface CreditEntry {
  readonly name: string;
  readonly by: string;
  readonly license: string;
  readonly url: string;
  readonly note: string;
}

export const OPEN_SOURCE_CREDITS: ReadonlyArray<CreditEntry> = [
  {
    name: "T3 Code",
    by: "T3 Tools Inc.",
    license: "MIT",
    url: "https://github.com/pingdotgg/t3code",
    note: "Electron shell and updater, runtime and protocol foundations, provider and source-control adapters, and browser test harness.",
  },
  {
    name: "MonoCode",
    by: "Nick",
    license: "MIT",
    url: "https://github.com/hardbeat920/monocode",
    note: "Streaming word reveal, live run window, quote selection menu, and diff polish.",
  },
  {
    name: "Pi",
    by: "Mario Zechner & Earendil Works",
    license: "MIT",
    url: "https://github.com/earendil-works/pi",
    note: "Model wire, turn loop, and QuickJS code-mode runtime inside @caveman-ai/harness.",
  },
  {
    name: "@pierre/trees & @headless-tree/core",
    by: "Pierre & Lukas Bach",
    license: "Apache-2.0 / MIT",
    url: "https://github.com/pierrecomputer/pierre",
    note: "File-type icon resolver and sprite.",
  },
  {
    name: "Hugeicons",
    by: "Hugeicons",
    license: "MIT",
    url: "https://github.com/hugeicons",
    note: "Interface icon set bundled into the client.",
  },
  {
    name: "Matt Pocock's skills",
    by: "Matt Pocock",
    license: "MIT",
    url: "https://github.com/mattpocock/skills",
    note: "Grill mode's skill, adapted from the grilling skill.",
  },
  {
    name: "agent-desktop & quickjs-wasi",
    by: "Vercel Labs",
    license: "Apache-2.0 / MIT",
    url: "https://github.com/vercel-labs/agent-desktop",
    note: "macOS computer-use helper and QuickJS-NG WebAssembly runtime.",
  },
  {
    name: "node-datachannel & libdatachannel",
    by: "Murat Doğan & Paul-Louis Ageneau",
    license: "MPL-2.0",
    url: "https://github.com/paullouisageneau/libdatachannel",
    note: "Direct WebRTC data channels between your devices.",
  },
  {
    name: "TypeBox",
    by: "Haydn Paterson",
    license: "MIT",
    url: "https://github.com/sinclairzx81/typebox",
    note: "JSON Schema typing bundled in the harness.",
  },
  {
    name: "Super Visuals & Night wallpapers",
    by: "Ahmed Hassan (@supervisuals), Wikimedia, NASA & ESO",
    license: "CC BY / Public domain",
    url: "https://www.figma.com/@supervisuals",
    note: "Theme backgrounds and night-sky artwork.",
  },
  {
    name: "Caveman",
    by: "Julius Brussee & contributors",
    license: "Apache-2.0",
    url: "https://github.com/JuliusBrussee/caveman",
    note: "Local proxy, MCP server, and compression engine.",
  },
];

export const NOTICES_URL =
  "https://github.com/caveman-ai/caveman-code/blob/main/THIRD_PARTY_NOTICES.md";

export function OpenSourceCredits() {
  const [open, setOpen] = useState(false);
  const location = useLocation();
  const navigate = useNavigate();

  useEffect(() => {
    const onOpen = () => setOpen(true);
    window.addEventListener(OPEN_SOURCE_CREDITS_EVENT, onOpen);
    return () => window.removeEventListener(OPEN_SOURCE_CREDITS_EVENT, onOpen);
  }, []);

  // /settings/general?credits=1 (Help > Open-Source Credits while the window is still loading).
  useEffect(() => {
    const params = new URLSearchParams(location.search);
    if (params.get("credits") !== "1") return;
    queueMicrotask(() => setOpen(true));
    params.delete("credits");
    const nextSearch = params.toString();
    void navigate(`${location.pathname}${nextSearch ? `?${nextSearch}` : ""}`, { replace: true });
  }, [location.pathname, location.search, navigate]);

  return (
    <Dialog.Root open={open} onOpenChange={setOpen}>
      <Dialog.Portal>
        <Dialog.Overlay className={`fixed inset-0 z-50 bg-black/60 ${overlayMotion}`} />
        <Dialog.Content
          ref={clickOrigin}
          onOpenAutoFocus={(e) => {
            e.preventDefault();
            (e.currentTarget as HTMLElement).focus();
          }}
          className={`dashboard-scope fixed inset-0 z-50 m-auto flex h-[min(620px,calc(100dvh-4rem))] w-[min(640px,calc(100vw-2rem))] flex-col overflow-hidden rounded-xl border border-border bg-popover text-popover-foreground shadow-overlay outline-none ${modalMotion}`}
        >
          <div className="shrink-0 border-b border-border px-6 pb-4 pt-5">
            <Dialog.Title className="text-[15px] font-semibold leading-5 tracking-[-0.01em] text-foreground">
              Open-source credits
            </Dialog.Title>
            <Dialog.Description className="mt-1.5 text-[13px] leading-5 text-muted-foreground">
              Caveman Code stands on the shoulders of generous open-source builders, researchers,
              and artists. Thank you to everyone whose work made this app possible.
            </Dialog.Description>
          </div>
          <ul className="min-h-0 flex-1 divide-y divide-border overflow-y-auto px-6 py-2">
            {OPEN_SOURCE_CREDITS.map((item) => (
              <li key={item.name} className="py-3">
                <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                  <a
                    href={item.url}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 text-[13px] font-medium text-foreground underline-offset-2 hover:underline"
                  >
                    {item.name}
                    <Icon icon={ArrowUpRight01Icon} className="size-3 text-muted-foreground" />
                  </a>
                  <span className="text-[12px] text-muted-foreground">{item.by}</span>
                  <span className="ml-auto font-mono text-[11px] text-muted-foreground">
                    {item.license}
                  </span>
                </div>
                <p className="mt-1 text-[12.5px] leading-5 text-muted-foreground">{item.note}</p>
              </li>
            ))}
          </ul>
          <div className="flex shrink-0 items-center justify-between gap-4 border-t border-border bg-background/40 px-6 py-3">
            <a
              href={NOTICES_URL}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 text-[12px] text-muted-foreground underline-offset-2 hover:text-foreground hover:underline"
            >
              Full license texts (THIRD_PARTY_NOTICES.md)
              <Icon icon={ArrowUpRight01Icon} className="size-3" />
            </a>
            <Button variant="outline" size="sm" onClick={() => setOpen(false)}>
              Close
            </Button>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
