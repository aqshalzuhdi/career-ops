"use client";

import Swal from "sweetalert2";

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
    customClass: {
      popup: "rounded-lg border border-border text-sm",
      confirmButton: "rounded-md px-3.5 py-2 text-xs font-medium",
      cancelButton: "rounded-md px-3.5 py-2 text-xs font-medium",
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
    timer: 2600,
    timerProgressBar: true,
    background: opts.background,
    color: opts.color,
    customClass: { popup: "rounded-md border border-border text-xs shadow-md" },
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
    timer: 4200,
    timerProgressBar: true,
    background: opts.background,
    color: opts.color,
    customClass: { popup: "rounded-md border border-border text-xs shadow-md" },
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
  });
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
  });
  return Boolean(result.isConfirmed);
}
