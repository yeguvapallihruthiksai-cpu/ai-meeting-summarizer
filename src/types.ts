export interface ActionItem {
  description: string;
  owner?: string;
  deadline?: string;
}

export interface MeetingAnalysis {
  id: string;
  title: string;
  date: string;
  transcript: string;
  executiveSummary: string;
  keyDecisions: string[];
  actionItems: ActionItem[];
  risks: string[];
  followUpEmail: string;
  createdAt: string;
}

export interface AnalyzeMeetingRequest {
  title: string;
  date: string;
  transcript: string;
}

export interface AnalyzeMeetingResponse {
  executiveSummary: string;
  keyDecisions: string[];
  actionItems: ActionItem[];
  risks: string[];
  followUpEmail: string;
}
