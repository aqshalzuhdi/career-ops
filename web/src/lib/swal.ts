"use client";

import Swal from "sweetalert2";
import "sweetalert2/dist/sweetalert2.min.css";

function baseOptions() {
  const isDark =
    typeof document !== "undefined" &&
    (document.documentElement.classList.contains("dark") ||
      document.documentElement.getAttribute("data-theme") === "dark");
  return {
    background: isDark ? "#111113" : "#ffffff",
    color: isDark ? "#f4f4f5" : "#18181b",
    confirmButtonColor: isDark ? "#3f3f46" : "#18181b",
    cancelButtonColor: isDark ? "#27272a" : "#e4e4e7",
    didOpen: (popup: HTMLElement) => {
      const container = popup.closest(".swal2-container") as HTMLElement | null;
      if (container) container.style.zIndex = "10050";
    },
  };
}

export function toastSuccess(title: string, text?: string): void {
  if (typeof window === "undefined") return;
  const opts = baseOptions();
  void Swal.fire({
    toast: true,
    position: "top-end",
    icon: "success",
    title,
    ...(text ? { text } : {}),
    showConfirmButton: false,
    timer: 3000,
    timerProgressBar: true,
    background: opts.background,
    color: opts.color,
    didOpen: opts.didOpen,
    customClass: { popup: "rounded-md border border-border text-xs shadow-lg" },
  });
}

export function toastError(title: string, text?: string): void {
  if (typeof window === "undefined") return;
  const opts = baseOptions();
  void Swal.fire({
    toast: true,
    position: "top-end",
    icon: "error",
    title,
    ...(text ? { text } : {}),
    showConfirmButton: false,
    timer: 4500,
    timerProgressBar: true,
    background: opts.background,
    color: opts.color,
    didOpen: opts.didOpen,
    customClass: { popup: "rounded-md border border-border text-xs shadow-lg" },
  });
}

export function alertError(title: string, text?: string): void {
  if (typeof window === "undefined") return;
  const opts = baseOptions();
  void Swal.fire({
    icon: "error",
    title,
    ...(text ? { text } : {}),
    confirmButtonText: "Mengerti",
    background: opts.background,
    color: opts.color,
    confirmButtonColor: "#dc2626",
    didOpen: opts.didOpen,
  });
}

export function alertSuccess(title: string, text?: string): void {
  if (typeof window === "undefined") return;
  const opts = baseOptions();
  void Swal.fire({
    icon: "success",
    title,
    ...(text ? { text } : {}),
    confirmButtonText: "OK",
    background: opts.background,
    color: opts.color,
    confirmButtonColor: opts.confirmButtonColor,
    didOpen: opts.didOpen,
  });
}


export async function alertInfo(title: string, text?: string, confirmButtonText = "OK"): Promise<void> {
  if (typeof window === "undefined") return;
  const opts = baseOptions();
  await Swal.fire({
    icon: "info",
    title,
    ...(text ? { text } : {}),
    confirmButtonText,
    background: opts.background,
    color: opts.color,
    confirmButtonColor: opts.confirmButtonColor,
    didOpen: opts.didOpen,
  });
}

export function notifyMsg(msg: { text: string; tone?: "error" | "ok" } | null): void {
  if (!msg?.text) return;
  if (msg.tone === "error") alertError("Terjadi Kesalahan", msg.text);
  else toastSuccess(msg.text);
}

export async function confirmAction(params: {
  title: string;
  text?: string;
  confirmText?: string;
  cancelText?: string;
  danger?: boolean;
}): Promise<boolean> {
  if (typeof window === "undefined") return false;
  const opts = baseOptions();
  const result = await Swal.fire({
    icon: params.danger ? "warning" : "question",
    title: params.title,
    ...(params.text ? { text: params.text } : {}),
    showCancelButton: true,
    confirmButtonText: params.confirmText || (params.danger ? "Ya, lanjutkan" : "Ya"),
    cancelButtonText: params.cancelText || "Batal",
    reverseButtons: true,
    background: opts.background,
    color: opts.color,
    confirmButtonColor: params.danger ? "#dc2626" : opts.confirmButtonColor,
    cancelButtonColor: opts.cancelButtonColor,
    didOpen: opts.didOpen,
  });
  return Boolean(result.isConfirmed);
}
