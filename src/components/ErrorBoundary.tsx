import React, { Component, ErrorInfo, ReactNode } from 'react';
import { AlertTriangle, RefreshCw, Home } from 'lucide-react';
import { formatErrorText } from '../lib/formatApiError.ts';

interface Props {
  children: ReactNode;
}

interface State {
  hasError: boolean;
  error: Error | null;
  errorInfo: ErrorInfo | null;
}

export class ErrorBoundary extends React.Component<Props, State> {
  constructor(props: Props) {
    super(props);
    this.state = {
      hasError: false,
      error: null,
      errorInfo: null
    };
  }

  public static getDerivedStateFromError(error: Error): State {
    return { hasError: true, error, errorInfo: null };
  }

  public componentDidCatch(error: Error, errorInfo: ErrorInfo) {
    console.error('Uncaught application error in React tree:', error, errorInfo);
    this.setState({ errorInfo });

    // If dynamic chunk loading failed or a dev server restart split lazy React dep hashes, auto-refresh once
    const msg = typeof error?.message === 'string' ? error.message : '';
    const isChunkError = /Failed to fetch dynamically imported module/i.test(msg);
    const isStaleDevReactMismatch =
      import.meta.env.DEV &&
      /Cannot read properties of null \(reading '(useState|useEffect|useContext|useRef|useMemo|useCallback|useReducer|useLayoutEffect)'\)|Invalid hook call/i.test(
        msg
      );

    if (isChunkError || isStaleDevReactMismatch) {
      const reloadKey = 'madecc_chunk_reload_' + (isStaleDevReactMismatch ? 'react_dep_hash' : msg);
      if (typeof window !== 'undefined' && !sessionStorage.getItem(reloadKey)) {
        sessionStorage.setItem(reloadKey, 'true');
        setTimeout(() => {
          window.location.reload();
        }, 200);
      }
    }
  }


  public render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-slate-950 text-slate-100 flex items-center justify-center p-6">
          <div className="max-w-lg w-full bg-slate-900 border border-slate-800 rounded-2xl p-8 shadow-2xl text-center space-y-6">
            <div className="w-16 h-16 bg-amber-500/10 border border-amber-500/30 rounded-2xl flex items-center justify-center mx-auto text-amber-400">
              <AlertTriangle className="w-8 h-8" />
            </div>

            <div className="space-y-2">
              <h1 className="text-xl sm:text-2xl font-bold text-white tracking-tight">
                MADECC Platform Display Notice
              </h1>
              <p className="text-slate-400 text-sm leading-relaxed">
                The application encountered an unexpected runtime state. You can refresh the display or return to the main homepage to continue.
              </p>
            </div>

            {this.state.error && (
              <div className="bg-slate-950/80 border border-slate-800 rounded-lg p-3 text-xs font-mono text-amber-300 text-left overflow-auto max-h-32">
                {formatErrorText(this.state.error.message ?? this.state.error, 'Unexpected runtime error.')}
              </div>
            )}

            <div className="flex flex-col sm:flex-row items-center justify-center gap-3 pt-2">
              <button
                type="button"
                onClick={() => window.location.reload()}
                className="w-full sm:w-auto px-5 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-sm flex items-center justify-center gap-2 transition-colors cursor-pointer shadow-lg shadow-amber-500/20"
              >
                <RefreshCw className="w-4 h-4" /> Reload Application
              </button>
              <button
                type="button"
                onClick={() => {
                  this.setState({ hasError: false, error: null, errorInfo: null });
                  window.location.href = '/';
                }}
                className="w-full sm:w-auto px-5 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 font-semibold text-sm flex items-center justify-center gap-2 transition-colors cursor-pointer border border-slate-700"
              >
                <Home className="w-4 h-4" /> Go to Homepage
              </button>
            </div>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}

export default ErrorBoundary;
