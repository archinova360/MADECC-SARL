/**
 * Utility functions for optimization and formatting
 */
import {
  ensureAbsoluteUrl,
  getYouTubeEmbedUrl,
  getOptimizedImageUrl,
  resolveMediaUrl,
  resolveVideoUrl,
  isHtmlSharePageUrl,
  reportMediaLoadWarning,
} from './mediaUrlResolver.ts';

export {
  ensureAbsoluteUrl,
  getYouTubeEmbedUrl,
  getOptimizedImageUrl,
  resolveMediaUrl,
  resolveVideoUrl,
  isHtmlSharePageUrl,
  reportMediaLoadWarning,
};


/**
 * Utility to trigger CSV file download in browser
 */
export function exportToCSV(filename: string, headers: string[], rows: (string | number)[][]): void {
  if (typeof window === 'undefined') return;
  const csvContent = [
    headers.join(','),
    ...rows.map(row => row.map(cell => `"${String(cell).replace(/"/g, '""')}"`).join(','))
  ].join('\n');

  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.setAttribute('href', url);
  link.setAttribute('download', filename);
  link.style.visibility = 'hidden';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
}

export { 
  formatCurrency, 
  DEFAULT_CURRENCY, 
  SUPPORTED_CURRENCIES, 
  getCurrencySymbol, 
  getProjectCurrency 
} from '../services/currency.ts';

