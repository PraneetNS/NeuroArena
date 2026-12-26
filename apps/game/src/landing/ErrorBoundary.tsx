/**
 * Global React Error Boundary & Anomaly Recovery Screen.
 * Catches unhandled UI / rendering exceptions, captures diagnostic error logs,
 * offers recovery actions (Restart, Export Emergency Save, Hardware Report),
 * and prevents raw stack traces from exposing confusing internals to players.
 */

import { Component, ErrorInfo, ReactNode } from 'react';
import './landing.css';

export interface ErrorBoundaryProps {
  children: ReactNode;
  onExportEmergencySave?: () => void;
  onOpenDiagnostics?: () => void;
}

export interface ErrorBoundaryState {
  hasError: boolean;
  error: Error | null;
  errorId: string;
  sanitizedMessage: string;
  showTechnicalDetails: boolean;
  copiedDetails: boolean;
}

export class GlobalErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  constructor(props: ErrorBoundaryProps) {
    super(props);
    this.state = {
      hasError: false,
      error: null,
      errorId: '',
      sanitizedMessage: '',
      showTechnicalDetails: false,
      copiedDetails: false
    };
  }

  static getDerivedStateFromError(error: Error): Partial<ErrorBoundaryState> {
    const errorId = `ERR-${Date.now().toString(36).toUpperCase()}-${Math.floor(Math.random() * 1000).toString(36).toUpperCase()}`;
    
    // Sanitize technical messages for players
    let sanitizedMessage = 'Something went wrong and the game had to stop.';
    const msg = error?.message || '';

    if (msg.includes('WebGPU') || msg.includes('GPUAdapter') || msg.includes('GPUDevice')) {
      sanitizedMessage = 'The graphics card stopped answering.';
    } else if (msg.includes('SharedArrayBuffer') || msg.includes('crossOriginIsolated')) {
      sanitizedMessage = 'This page may not share memory between threads, which the game needs here.';
    } else if (msg.includes('QuotaExceededError') || msg.includes('quota')) {
      sanitizedMessage = 'The browser has no room left to save your game.';
    } else if (msg.includes('NetworkError') || msg.includes('Failed to fetch')) {
      sanitizedMessage = 'A file the game needs could not be downloaded. Check your connection.';
    }

    return {
      hasError: true,
      error,
      errorId,
      sanitizedMessage
    };
  }

  componentDidCatch(error: Error, errorInfo: ErrorInfo) {
    console.error('[NeuroArena] Global Error Boundary caught unhandled exception:', error, errorInfo);
    // Push error to session diagnostic history for playtest feedback export
    if (typeof window !== 'undefined') {
      const existing = (window as any).__na_error_log || [];
      existing.push({
        timestamp: new Date().toISOString(),
        errorId: this.state.errorId,
        message: error?.message,
        componentStack: errorInfo?.componentStack
      });
      (window as any).__na_error_log = existing;
    }
  }

  handleRestart = () => {
    window.location.reload();
  };

  handleCopyDetails = () => {
    const details = {
      errorId: this.state.errorId,
      sanitizedMessage: this.state.sanitizedMessage,
      rawMessage: this.state.error?.message,
      stack: this.state.error?.stack,
      userAgent: navigator.userAgent,
      time: new Date().toISOString()
    };
    navigator.clipboard?.writeText(JSON.stringify(details, null, 2)).then(() => {
      this.setState({ copiedDetails: true });
      setTimeout(() => this.setState({ copiedDetails: false }), 2000);
    });
  };

  render() {
    if (this.state.hasError) {
      const { errorId, error, sanitizedMessage, showTechnicalDetails, copiedDetails } = this.state;
      return (
        <div className="na-dialog-back" role="alert">
          <section>
            <h2>The game stopped</h2>
            <p>{sanitizedMessage}</p>
            <p>Your pages and finished models are saved in this browser. Reload to continue, or download a save file first.</p>
            <div className="row">
              <button className="na-button na-button--primary na-button--md" onClick={this.handleRestart}>Reload the game</button>
              {this.props.onExportEmergencySave && <button className="na-button na-button--secondary na-button--md" onClick={this.props.onExportEmergencySave}>Download save file</button>}
              {this.props.onOpenDiagnostics && <button className="na-button na-button--ghost na-button--md" onClick={this.props.onOpenDiagnostics}>Hardware report</button>}
            </div>
            <div className="row">
              <button className="na-lumen-link" aria-expanded={showTechnicalDetails} onClick={() => this.setState({ showTechnicalDetails: !showTechnicalDetails })}>{showTechnicalDetails ? 'Hide details' : 'Technical details'}</button>
              {showTechnicalDetails && <button className="na-lumen-link" onClick={this.handleCopyDetails}>{copiedDetails ? 'Copied' : 'Copy for a bug report'}</button>}
            </div>
            {showTechnicalDetails && <pre>{`${errorId}\n${error?.message || 'Unknown error'}\n${new Date().toISOString()}`}</pre>}
          </section>
        </div>
      );
    }

    return this.props.children;
  }
}
