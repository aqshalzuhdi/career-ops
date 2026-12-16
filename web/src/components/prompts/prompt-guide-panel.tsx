"use client";

import { useState } from "react";
import { BookOpen, X } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";

type GuideTab = "konsep" | "preset" | "tutorial" | "api";

const PRESET_GUIDE = [
  {
    name: "Gacor & Hemat Token (Recommended)",
    temp: "0.2",
    humanize: "Sanitize",
    desc: "Guardrails + TOON + H47 balanced + Zod + Anti-Halu.",
    bestFor: "Pemakaian harian seimbang antara akurasi & hemat token.",
  },
  {
    name: "Strict Anti-Halusinasi",
    temp: "0.1",
    humanize: "Auto-Rewrite",
    desc: "Akurasi maksimal, tanpa H47, Zod retry 3x, Anti-Halu ketat.",
    bestFor: "Tailored CV teknis / manufaktur (tools, protokol, angka).",
  },
  {
    name: "Natural Human Writer",
    temp: "0.45",
    humanize: "Auto-Rewrite",
    desc: "Anti-slop + Natural Burstiness, bahasa luwes ala manusia.",
    bestFor: "Cover Letter, email HR, & lolos deteksi AI (GPTZero).",
  },
  {
    name: "Executive & Senior Deep Context",
    temp: "0.25",
    humanize: "Auto-Rewrite",
    desc: "Membaca seluruh JD & CV tanpa pemangkasan H47.",
    bestFor: "Posisi Lead/Manager/Architect dengan konteks kompleks.",
  },
  {
    name: "Storytelling & Cold Outreach",
    temp: "0.6",
    humanize: "Auto-Rewrite",
    desc: "Narasi persuasif dan ritme kalimat bervariasi.",
    bestFor: "Cold email hiring manager, pesan referral LinkedIn.",
  },
  {
    name: "Ultra Hemat Token",
    temp: "0.1",
    humanize: "Sanitize",
    desc: "Kompresi H47 agresif + serialisasi TOON.",
    bestFor: "Menekan biaya token untuk JD sangat panjang.",
  },
  {
    name: "Fast Bulk Discovery",
    temp: "0.1",
    humanize: "Sanitize",
    desc: "Ringan dan cepat.",
    bestFor: "Scan puluhan lowongan sekaligus di Explore / Portal.",
  },
  {
    name: "Raw Passthrough (Tanpa Optimasi)",
    temp: "0.3",
    humanize: "Off",
    desc: "Kirim prompt apa adanya tanpa kompresi/retry.",
    bestFor: "Debugging atau melihat output mentah model AI.",
  },
];

export function PromptGuidePanel({ onClose }: { onClose: () => void }) {
  const [tab, setTab] = useState<GuideTab>("tutorial");

  const tabs: { id: GuideTab; label: string }[] = [
    { id: "tutorial", label: "Cara Pakai & Customize" },
    { id: "preset", label: "8 Pipeline Preset" },
    { id: "konsep", label: "Konsep & Fitur Pipeline" },
    { id: "api", label: "API & Rekomendasi" },
  ];

  return (
    <div className="rounded-md border border-border bg-surface p-4 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-3">
        <div className="flex items-center gap-2">
          <BookOpen className="size-4 text-foreground" />
          <h2 className="text-sm font-semibold text-foreground">Panduan Penggunaan Prompt &amp; AI Pipeline</h2>
          <Badge variant="outline">How-to-Use</Badge>
        </div>
        <Button type="button" variant="outline" size="sm" onClick={onClose}>
          <X className="size-3.5" /> Tutup Panduan
        </Button>
      </div>

      <div className="flex flex-wrap gap-1.5">
        {tabs.map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setTab(t.id)}
            className={`cursor-pointer rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
              tab === t.id
                ? "bg-foreground text-background"
                : "border border-border bg-bg text-muted hover:text-foreground"
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {tab === "tutorial" && (
        <div className="grid gap-3 md:grid-cols-2 text-xs text-muted">
          <div className="rounded border border-border bg-bg p-3 space-y-1.5">
            <div className="font-semibold text-foreground">1. Cara Cepat Memakai Template &amp; Preset</div>
            <ol className="list-decimal pl-4 space-y-1">
              <li>Pilih tab <strong className="text-foreground">Slot Fitur</strong> di atas (misal <code className="text-foreground">Tailored CV</code> atau <code className="text-foreground">Cover Letter</code>).</li>
              <li>Klik tombol <strong className="text-foreground">Pakai</strong> pada kartu template yang cocok.</li>
              <li>Dropdown <strong className="text-foreground">Pipeline Preset Aktif</strong> otomatis mengikuti preset default template tersebut.</li>
              <li>Anda bisa mengganti preset di dropdown atas kapan saja tanpa mengubah teks prompt.</li>
            </ol>
          </div>

          <div className="rounded border border-border bg-bg p-3 space-y-1.5">
            <div className="font-semibold text-foreground">2. Membuat Template Custom Pribadi</div>
            <ol className="list-decimal pl-4 space-y-1">
              <li>Klik <strong className="text-foreground">Duplicate &amp; Edit</strong> pada kartu template yang paling mendekati kebutuhan Anda.</li>
              <li>Ubah <strong className="text-foreground">Nama Template</strong>, pilih <strong className="text-foreground">Pipeline Preset Default</strong>, lalu sesuaikan <strong className="text-foreground">System Prompt</strong>.</li>
              <li>Klik <strong className="text-foreground">Preview Hasil Nyata</strong> di popup untuk melihat contoh output beserta marking teks.</li>
              <li>Klik <strong className="text-foreground">Simpan &amp; Aktifkan</strong> (tersimpan sebagai <strong className="text-foreground">Custom Pribadi</strong>).</li>
            </ol>
          </div>

          <div className="rounded border border-border bg-bg p-3 space-y-1.5">
            <div className="font-semibold text-foreground">3. Membandingkan Preset (A vs B)</div>
            <ol className="list-decimal pl-4 space-y-1">
              <li>Di kotak <strong className="text-foreground">Contoh Hasil Nyata Preset Aktif</strong>, klik <strong className="text-foreground">Bandingkan Preset (A vs B)</strong>.</li>
              <li>Pilih Preset A dan Preset B (misal <strong className="text-foreground">Strict Anti-Halusinasi</strong> vs <strong className="text-foreground">Natural Human Writer</strong>).</li>
              <li>Lihat perbedaan gaya bahasa berdampingan lengkap dengan warna marking alasan pemilihan kata.</li>
            </ol>
          </div>

          <div className="rounded border border-border bg-bg p-3 space-y-1.5">
            <div className="font-semibold text-foreground">4. Memantau Telemetri Pipeline</div>
            <p>
              Gulir ke tabel <strong className="text-foreground">Telemetri Pipeline</strong> di bawah untuk mengecek jumlah token yang dihemat, skor <strong className="text-foreground">Grounding (G)</strong> (akurasi terhadap CV), skor <strong className="text-foreground">Slop (S)</strong> (makin rendah makin natural), dan status Guardrails.
            </p>
          </div>
        </div>
      )}

      {tab === "preset" && (
        <div className="overflow-x-auto rounded border border-border">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-border bg-bg text-[11px] uppercase text-faint">
              <tr>
                <th className="px-3 py-2">Nama Preset</th>
                <th className="px-3 py-2">Temp</th>
                <th className="px-3 py-2">Humanize</th>
                <th className="px-3 py-2">Karakteristik</th>
                <th className="px-3 py-2">Cocok Untuk</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border bg-bg/50">
              {PRESET_GUIDE.map((p) => (
                <tr key={p.name}>
                  <td className="px-3 py-2 font-medium text-foreground whitespace-nowrap">{p.name}</td>
                  <td className="px-3 py-2 font-mono text-muted">{p.temp}</td>
                  <td className="px-3 py-2 text-muted whitespace-nowrap">{p.humanize}</td>
                  <td className="px-3 py-2 text-muted">{p.desc}</td>
                  <td className="px-3 py-2 text-muted">{p.bestFor}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {tab === "konsep" && (
        <div className="grid gap-3 md:grid-cols-2 text-xs text-muted">
          <div className="rounded border border-border bg-bg p-3 space-y-1.5">
            <div className="font-semibold text-foreground">Prompt Template vs Pipeline Preset</div>
            <p>
              <strong className="text-foreground">Prompt Template</strong> mengatur <em>apa</em> yang harus ditulis AI (instruksi peran, format, dan variabel seperti <code className="text-foreground">{"{{job_description}}"}</code>).
            </p>
            <p>
              <strong className="text-foreground">Pipeline Preset</strong> mengatur <em>bagaimana</em> input/output diproses sebelum dan sesudah memanggil model AI.
            </p>
          </div>

          <div className="rounded border border-border bg-bg p-3 space-y-1.5">
            <div className="font-semibold text-foreground">Lapisan Optimasi &amp; Keamanan Pipeline</div>
            <ul className="list-disc pl-4 space-y-1">
              <li><strong className="text-foreground">Guardrails</strong>: Menahan prompt injection &amp; kebocoran PII/secret.</li>
              <li><strong className="text-foreground">TOON &amp; H47</strong>: Memadatkan data JSON &amp; JD panjang di CPU untuk menghemat token.</li>
              <li><strong className="text-foreground">Zod Retry</strong>: Memastikan output JSON valid hingga 3x percobaan ulang.</li>
              <li><strong className="text-foreground">Anti-Halu Check</strong>: Mencocokkan klaim teknologi/angka terhadap CV master.</li>
              <li><strong className="text-foreground">Natural Burstiness</strong>: Memvariasikan panjang &amp; awalan kalimat agar lolos AI detector.</li>
            </ul>
          </div>
        </div>
      )}

      {tab === "api" && (
        <div className="grid gap-3 md:grid-cols-2 text-xs text-muted">
          <div className="rounded border border-border bg-bg p-3 space-y-1.5">
            <div className="font-semibold text-foreground">Integrasi Public API (<code className="text-foreground">POST /api/v1/tailored-cv</code>)</div>
            <p>
              Jika tidak mengirim parameter preset/template, API otomatis memakai settingan aktif Anda di <code className="text-foreground">/prompts</code>. Anda juga dapat mengirim override per request:
            </p>
            <ul className="list-disc pl-4 space-y-1 font-mono text-[11px]">
              <li><span className="text-foreground">presetId</span>: &quot;strict-anti-halu&quot; | &quot;human-natural-writer&quot;</li>
              <li><span className="text-foreground">templateId</span>: ID template master atau custom pribadi</li>
              <li><span className="text-foreground">enablePipeline</span>: true / false</li>
            </ul>
            <p>Response API menyertakan objek <code className="text-foreground">aiTelemetry</code> (hemat token, skor grounding, skor slop).</p>
          </div>

          <div className="rounded border border-border bg-bg p-3 space-y-1.5">
            <div className="font-semibold text-foreground">Rekomendasi Kombinasi Cepat</div>
            <ul className="list-disc pl-4 space-y-1">
              <li><strong className="text-foreground">CV Teknis / Manufaktur / Engineering</strong>: Template <em>Tech &amp; Engineering Deep-Dive</em> + Preset <em>Strict Anti-Halusinasi</em>.</li>
              <li><strong className="text-foreground">Cover Letter / Email HR</strong>: Template <em>Problem-Solution Case Study</em> + Preset <em>Natural Human Writer</em>.</li>
              <li><strong className="text-foreground">Screening Banyak Lowongan</strong>: Template <em>Strict Dealbreaker Filter</em> + Preset <em>Fast Bulk Discovery</em>.</li>
            </ul>
          </div>
        </div>
      )}
    </div>
  );
}
