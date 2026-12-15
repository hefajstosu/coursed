"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  approveImportCandidate,
  markImportDuplicate,
  rejectImportCandidate,
  type ImportActionResult,
} from "@/server/actions/admin/imports";

export function ImportCandidateActions({ candidateId }: { candidateId: string }) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [mode, setMode] = useState<"idle" | "reject" | "duplicate">("idle");
  const [value, setValue] = useState("");

  const run = (fn: () => Promise<ImportActionResult>, success: string) =>
    startTransition(async () => {
      const res = await fn();
      if (!res.ok) {
        toast.error(res.error);
        router.refresh();
        return;
      }
      toast.success(success);
      if (res.redirectTo) router.push(res.redirectTo);
      else router.refresh();
    });

  if (mode !== "idle") {
    const isReject = mode === "reject";
    return (
      <form
        className="flex gap-2 items-center"
        onSubmit={(e) => {
          e.preventDefault();
          if (isReject) {
            run(() => rejectImportCandidate({ candidateId, reason: value }), "Odrzucono.");
          } else {
            run(
              () => markImportDuplicate({ candidateId, courseSlug: value }),
              "Oznaczono jako duplikat.",
            );
          }
        }}
      >
        <Input
          autoFocus
          value={value}
          onChange={(e) => setValue(e.target.value)}
          placeholder={isReject ? "Powód (opcjonalnie)" : "Slug istniejącego kursu"}
          required={!isReject}
          className="h-8 w-56"
          disabled={isPending}
        />
        <Button size="sm" type="submit" disabled={isPending}>
          {isReject ? "Odrzuć" : "Zapisz"}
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
    <div className="flex gap-2 shrink-0">
      <Button
        size="sm"
        onClick={() =>
          run(
            () => approveImportCandidate({ candidateId }),
            "Utworzono kurs w wersji roboczej.",
          )
        }
        disabled={isPending}
      >
        Utwórz szkic
      </Button>
      <Button size="sm" variant="outline" onClick={() => setMode("duplicate")} disabled={isPending}>
        Duplikat
      </Button>
      <Button size="sm" variant="outline" onClick={() => setMode("reject")} disabled={isPending}>
        Odrzuć
      </Button>
    </div>
  );
}
