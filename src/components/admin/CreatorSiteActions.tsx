"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  optOutCreatorSite,
  revokeOptOut,
  sendArt14Notice,
  setCreatorContactEmail,
  type CreatorActionResult,
} from "@/server/actions/admin/creators";

export function CreatorSiteActions({
  domain,
  contactEmail,
  optedOut,
  canSendNotice,
  isAdmin,
}: {
  domain: string;
  contactEmail: string | null;
  optedOut: boolean;
  canSendNotice: boolean;
  isAdmin: boolean;
}) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [mode, setMode] = useState<"idle" | "email" | "optout">("idle");
  const [value, setValue] = useState("");

  const run = (fn: () => Promise<CreatorActionResult>, fallback: string) =>
    startTransition(async () => {
      const res = await fn();
      if (!res.ok) toast.error(res.error);
      else {
        toast.success(res.message ?? fallback);
        setMode("idle");
        setValue("");
      }
      router.refresh();
    });

  if (mode !== "idle") {
    const isEmail = mode === "email";
    return (
      <form
        className="flex flex-wrap gap-2 items-center"
        onSubmit={(e) => {
          e.preventDefault();
          if (isEmail) {
            run(() => setCreatorContactEmail({ domain, email: value }), "Zapisano adres.");
          } else {
            run(() => optOutCreatorSite({ domain, note: value }), "Zablokowano domenę.");
          }
        }}
      >
        <Input
          autoFocus
          type={isEmail ? "email" : "text"}
          value={value}
          onChange={(e) => setValue(e.target.value)}
          placeholder={isEmail ? "kontakt@domena.pl (puste = usuń)" : "Notatka, np. mail z 16.12"}
          className="h-8 w-64"
          disabled={isPending}
        />
        <Button
          size="sm"
          type="submit"
          variant={isEmail ? "default" : "destructive"}
          disabled={isPending}
        >
          {isEmail ? "Zapisz" : "Wycofaj kursy i zablokuj"}
        </Button>
        <Button
          size="sm"
          variant="ghost"
          type="button"
          onClick={() => {
            setMode("idle");
            setValue("");
          }}
          disabled={isPending}
        >
          Anuluj
        </Button>
      </form>
    );
  }

  return (
    <div className="flex flex-wrap gap-2">
      {isAdmin && canSendNotice && (
        <Button
          size="sm"
          onClick={() => run(() => sendArt14Notice({ domain }), "Wysłano informację.")}
          disabled={isPending}
        >
          Wyślij informację (art. 14)
        </Button>
      )}
      <Button
        size="sm"
        variant="outline"
        onClick={() => {
          setValue(contactEmail ?? "");
          setMode("email");
        }}
        disabled={isPending}
      >
        {contactEmail ? "Zmień e-mail" : "Dodaj e-mail"}
      </Button>
      {isAdmin &&
        (optedOut ? (
          <Button
            size="sm"
            variant="outline"
            onClick={() => run(() => revokeOptOut({ domain }), "Zdjęto blokadę.")}
            disabled={isPending}
          >
            Zdejmij blokadę
          </Button>
        ) : (
          <Button size="sm" variant="outline" onClick={() => setMode("optout")} disabled={isPending}>
            Sprzeciw / usuń
          </Button>
        ))}
    </div>
  );
}
