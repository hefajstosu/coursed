import "server-only";
import { absoluteUrl } from "@/lib/seo";

const RESEND_KEY = process.env.AUTH_RESEND_KEY;
const FROM = process.env.EMAIL_FROM ?? "coursed.pl <noreply@coursed.pl>";

/**
 * Wysyłka maila przez Resend REST API (ten sam klucz co magic-link auth).
 * Best-effort: bez klucza to no-op (dev), błędy logujemy, nie rzucamy —
 * powiadomienia nie mogą wywalić akcji biznesowej. Zwraca, czy mail wyszedł
 * (dla wysyłek, które trzeba odnotować, np. informacja z art. 14 RODO).
 */
export async function sendEmail({
  to,
  subject,
  html,
  replyTo,
}: {
  to: string | string[];
  subject: string;
  html: string;
  replyTo?: string;
}): Promise<boolean> {
  if (!RESEND_KEY) return false;
  try {
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${RESEND_KEY}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ from: FROM, to, subject, html, reply_to: replyTo }),
    });
    if (!res.ok) {
      console.error("[mailer] Resend błąd", res.status, await res.text().catch(() => ""));
    }
    return res.ok;
  } catch (e) {
    console.error("[mailer] wysyłka nieudana", e);
    return false;
  }
}

export const isEmailConfigured = () => !!RESEND_KEY;

/** Escape wartości wstawianych w treść HTML maila (anty-injection). */
function esc(s: string): string {
  return s
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function layout(heading: string, bodyHtml: string): string {
  return `<div style="font-family:system-ui,-apple-system,sans-serif;max-width:520px;margin:0 auto;color:#18181b">
    <div style="background:#18181b;color:#fff;padding:14px 20px;border-radius:8px 8px 0 0;font-weight:700">coursed.pl</div>
    <div style="border:1px solid #e4e4e7;border-top:0;border-radius:0 0 8px 8px;padding:20px">
      <h1 style="font-size:18px;margin:0 0 12px">${heading}</h1>
      ${bodyHtml}
    </div>
  </div>`;
}

const STATUS_TEXT: Record<string, string> = {
  HIDDEN: "ukryta — jest widoczna tylko dla Ciebie i redakcji",
  REMOVED: "usunięta z katalogu",
};

export function reviewModeratedEmail(input: {
  courseTitle: string;
  courseSlug: string;
  status: "HIDDEN" | "REMOVED";
}) {
  const what = STATUS_TEXT[input.status];
  return {
    subject: `Twoja opinia o kursie „${input.courseTitle}" została zmoderowana`,
    html: layout(
      "Zmiana statusu Twojej opinii",
      `<p style="font-size:14px;line-height:1.6">Twoja opinia o kursie
        <a href="${absoluteUrl(`/kursy/${input.courseSlug}`)}" style="color:#18181b">${esc(input.courseTitle)}</a>
        została <strong>${what}</strong>.</p>
       <p style="font-size:14px;line-height:1.6">Zasady publikacji i moderacji opisuje
        <a href="${absoluteUrl("/zasady")}" style="color:#18181b">strona Zasady</a>.</p>`,
    ),
  };
}

export function courseRequestDecisionEmail(input: {
  title: string;
  decision: "ACCEPTED" | "REJECTED";
}) {
  const accepted = input.decision === "ACCEPTED";
  return {
    subject: accepted
      ? `Zgłoszony kurs „${input.title}" trafił do katalogu`
      : `Zgłoszenie kursu „${input.title}" zostało odrzucone`,
    html: layout(
      accepted ? "Dziękujemy za zgłoszenie kursu" : "Decyzja w sprawie zgłoszenia",
      accepted
        ? `<p style="font-size:14px;line-height:1.6">Zgłoszony przez Ciebie kurs <strong>${esc(input.title)}</strong>
            został przyjęty do katalogu coursed.pl i wkrótce pojawi się publicznie po opracowaniu przez redakcję.</p>`
        : `<p style="font-size:14px;line-height:1.6">Po weryfikacji zgłoszenie kursu <strong>${esc(input.title)}</strong>
            nie zostało przyjęte. Jeśli uważasz, że to pomyłka, odpowiedz na tę wiadomość.</p>`,
    ),
  };
}

export function criticGrantedEmail() {
  return {
    subject: "Otrzymujesz status zweryfikowanego krytyka na coursed.pl",
    html: layout(
      "Witamy w gronie krytyków",
      `<p style="font-size:14px;line-height:1.6">Redakcja nadała Twojemu kontu status
        <strong>zweryfikowanego krytyka</strong>. Twoje oceny i opinie są teraz oznaczane jako krytyk
        i wliczane do średniej krytyków.</p>
       <p style="font-size:14px;line-height:1.6">Prosimy o zapoznanie się z
        <a href="${absoluteUrl("/zasady")}" style="color:#18181b">zasadami</a> wystawiania opinii.</p>`,
    ),
  };
}

export function newReviewEmail(input: { courseTitle: string; courseSlug: string }) {
  return {
    subject: `Nowa opinia o kursie „${input.courseTitle}"`,
    html: layout(
      "Nowa opinia o obserwowanym kursie",
      `<p style="font-size:14px;line-height:1.6">Pojawiła się nowa opinia o kursie
        <a href="${absoluteUrl(`/kursy/${input.courseSlug}#opinie`)}" style="color:#18181b">${esc(input.courseTitle)}</a>,
        który obserwujesz.</p>
       <p style="font-size:12px;color:#71717a">Aby przestać obserwować, otwórz stronę kursu i kliknij „Obserwujesz".</p>`,
    ),
  };
}

/**
 * Informacja z art. 14 RODO dla twórcy, którego kursy trafiły do katalogu z publicznej
 * strony (plan-dane.md 7). Zawiera elementy wymagane przez art. 14 ust. 1–2.
 */
export function art14NoticeEmail(input: {
  domain: string;
  courses: { title: string; slug: string }[];
  contactEmail: string;
}) {
  const list = input.courses
    .slice(0, 10)
    .map(
      (c) =>
        `<li><a href="${absoluteUrl(`/kursy/${c.slug}`)}" style="color:#18181b">${esc(c.title)}</a></li>`,
    )
    .join("");
  const more = input.courses.length > 10 ? `<li>…i ${input.courses.length - 10} innych</li>` : "";
  const p = (html: string) => `<p style="font-size:14px;line-height:1.6">${html}</p>`;
  const contact = `<a href="mailto:${esc(input.contactEmail)}" style="color:#18181b">${esc(input.contactEmail)}</a>`;

  return {
    subject: `Kursy z ${input.domain} w katalogu coursed.pl — informacja o danych`,
    html: layout(
      "Twoje kursy są w katalogu coursed.pl",
      [
        p(
          `Dzień dobry, coursed.pl to katalog kursów z opiniami uczestników. Dodaliśmy do niego kursy ze strony <strong>${esc(input.domain)}</strong>:`,
        ),
        `<ul style="font-size:14px;line-height:1.6">${list}${more}</ul>`,
        p(
          "Jeśli na stronie kursu występuje imię i nazwisko prowadzącego, jest to dana osobowa, dlatego przekazujemy poniższe informacje (art. 14 RODO).",
        ),
        p(
          "<strong>Administrator:</strong> 1000 Miast Tomasz Wilkosz, pl. Grodnicki 1, 70-210 Szczecin, NIP 9551896675, kontakt: " +
            contact +
            ".",
        ),
        p(
          "<strong>Jakie dane i skąd:</strong> imię i nazwisko lub nazwa marki prowadzącego, tytuł, cena i adres strony kursu oraz publiczny adres e-mail kontaktowy — z publicznie dostępnej strony " +
            esc(input.domain) +
            ". Opis kursu w katalogu piszemy własnymi słowami.",
        ),
        p(
          "<strong>Cel i podstawa:</strong> prowadzenie katalogu i ocen kursów — nasz prawnie uzasadniony interes oraz interes osób szukających kursów (art. 6 ust. 1 lit. f RODO). Adres e-mail wykorzystujemy tylko do kontaktu w sprawie wpisu.",
        ),
        p(
          "<strong>Odbiorcy:</strong> dostawcy usług IT działający na nasze polecenie (hosting Vercel, baza danych Neon, wysyłka e-mail Resend, analiza treści stron Anthropic). Część z nich może przetwarzać dane poza EOG na podstawie standardowych klauzul umownych.",
        ),
        p(
          "<strong>Okres:</strong> dopóki kurs jest w katalogu. Po sprzeciwie zachowujemy tylko domenę i datę sprzeciwu, aby nie dodać kursów ponownie.",
        ),
        p(
          `<strong>Twoje prawa:</strong> dostęp do danych, sprostowanie, usunięcie, ograniczenie przetwarzania, <strong>sprzeciw</strong> (art. 21 RODO) oraz skarga do Prezesa UODO. Wystarczy odpowiedzieć na tę wiadomość albo napisać na ${contact}. Możesz też <a href="${absoluteUrl("/zasady#usuniecie-kursu")}" style="color:#18181b">przejąć listing</a> i samodzielnie poprawić dane.`,
        ),
        p("Nie podejmujemy wobec Ciebie zautomatyzowanych decyzji ani nie profilujemy."),
      ].join(""),
    ),
  };
}
