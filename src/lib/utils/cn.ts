import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export function formatCurrency(amount: number): string {
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
    maximumFractionDigits: 0,
  }).format(amount);
}

export function formatWeight(ounces: number, unit: 'imperial' | 'metric' = 'imperial'): string {
  if (unit === 'metric') {
    const grams = Math.round(ounces * 28.3495);
    return `${grams} g`;
  }
  return `${ounces.toFixed(1)} oz`;
}
