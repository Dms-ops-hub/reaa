export interface AzureFoundryMessage {
  role: 'system' | 'user' | 'assistant' | 'tool';
  content?: string | null;
  name?: string;
  tool_call_id?: string;
  tool_calls?: any[];
}

function convertGeminiToolsToOpenAI(tools?: any[]): any[] | undefined {
  if (!tools || !Array.isArray(tools) || tools.length === 0) return undefined;

  const openAiTools: any[] = [];
  for (const t of tools) {
    if (t.type === 'function' && t.function) {
      openAiTools.push(t);
    } else if (t.functionDeclarations && Array.isArray(t.functionDeclarations)) {
      for (const fn of t.functionDeclarations) {
        const params = fn.parameters || {};
        openAiTools.push({
          type: 'function',
          function: {
            name: fn.name,
            description: fn.description,
            parameters: {
              type: typeof params.type === 'string' ? params.type.toLowerCase() : 'object',
              properties: Object.fromEntries(
                Object.entries(params.properties || {}).map(([k, v]: [string, any]) => [
                  k,
                  {
                    type: typeof v.type === 'string' ? v.type.toLowerCase() : 'string',
                    description: v.description,
                  },
                ])
              ),
              required: params.required || [],
            },
          },
        });
      }
    }
  }

  return openAiTools.length > 0 ? openAiTools : undefined;
}

export const DEFAULT_AZURE_FOUNDRY_MODEL = 'gpt-oss-120b';
const MAX_RETRIES = 3;

export function isAzureFoundryEnabled(): boolean {
  return process.env.LLM_PROVIDER !== 'gemini';
}

export function getAzureFoundryModel(): string {
  return (process.env.AZURE_FOUNDRY_MODEL || DEFAULT_AZURE_FOUNDRY_MODEL).trim();
}

export function getAzureReasoningEffort(): string {
  return (process.env.AZURE_REASONING_EFFORT || 'medium').trim();
}

export function getAzureFoundryApiKey(): string {
  const key = process.env.AZURE_FOUNDRY_API_KEY;
  if (!key) {
    throw new Error('AZURE_FOUNDRY_API_KEY is not defined in environment variables.');
  }
  return key.trim();
}

export function normalizeAzureFoundryEndpoint(rawEndpoint?: string): string {
  const endpoint = (rawEndpoint || process.env.AZURE_FOUNDRY_ENDPOINT || '').trim();
  if (!endpoint) {
    throw new Error('AZURE_FOUNDRY_ENDPOINT is not defined in environment variables.');
  }
  if (endpoint.includes('/chat/completions')) {
    return endpoint;
  }
  const stripped = endpoint.replace(/\/+$/, '');
  if (stripped.endsWith('/openai/v1') || stripped.endsWith('/v1')) {
    return `${stripped}/chat/completions`;
  }
  return `${stripped}/openai/v1/chat/completions`;
}

function getAzureFoundryHeaders(apiKey: string): Record<string, string> {
  return {
    'Content-Type': 'application/json',
    'api-key': apiKey,
  };
}

export interface AzureFoundryToolCall {
  id: string;
  name: string;
  args: Record<string, any>;
}

export interface AzureFoundryUsage {
  prompt_tokens: number;
  cached_tokens: number;
  completion_tokens: number;
  reasoning_tokens: number;
  total_tokens: number;
}

export interface AzureFoundryCompletionResult {
  content: string;
  toolCalls: AzureFoundryToolCall[];
  usage: AzureFoundryUsage;
  latencyMs: number;
  rawHarmonyLeak: boolean;
}

export interface AzureFoundryCompletionParams {
  systemPrompt?: string;
  messages: AzureFoundryMessage[];
  tools?: any[];
  temperature?: number;
  max_completion_tokens?: number;
  max_tokens?: number;
  reasoning_effort?: string;
  model?: string;
  signal?: AbortSignal;
}

export interface AzureFoundryStreamParams {
  systemPrompt?: string;
  messages: AzureFoundryMessage[];
  temperature?: number;
  max_completion_tokens?: number;
  max_tokens?: number;
  reasoning_effort?: string;
  model?: string;
  signal?: AbortSignal;
  onUsage?: (usage: AzureFoundryUsage) => void;
}

function normalizeAzureUsage(raw: any): AzureFoundryUsage {
  const prompt_tokens = raw?.prompt_tokens ?? 0;
  const cached_tokens = raw?.prompt_tokens_details?.cached_tokens ?? 0;
  const completion_tokens = raw?.completion_tokens ?? 0;
  const reasoning_tokens = raw?.completion_tokens_details?.reasoning_tokens ?? 0;
  const total_tokens = raw?.total_tokens ?? prompt_tokens + completion_tokens;

  return {
    prompt_tokens,
    cached_tokens,
    completion_tokens,
    reasoning_tokens,
    total_tokens,
  };
}

function parseJsonSafe(raw: string): Record<string, any> {
  const trimmed = raw.trim();
  try {
    return JSON.parse(trimmed);
  } catch {
    return { raw: trimmed };
  }
}

export function stripHarmonyReasoning(text: string): string {
  if (!text) return '';
  let cleaned = text.replace(/<\|channel\|>analysis<\|message\|>[\s\S]*?<\|channel\|>final<\|message\|>/gi, '');
  cleaned = cleaned.replace(/<\|channel\|>analysis<\|message\|>[\s\S]*?(?:<\|end\|>|<\|return\|>|$)/gi, '');
  cleaned = cleaned.replace(/<think>[\s\S]*?<\/think>/gi, '');
  cleaned = cleaned.replace(/<\|(?:start|end|return|message|call|channel)\|>(?:assistant|user|system|final|commentary|analysis)?/gi, '');
  return cleaned.trim();
}

function extractFallbackToolCalls(rawContent: string): {
  cleanedContent: string;
  toolCalls: AzureFoundryToolCall[];
  rawHarmonyLeak: boolean;
} {
  let content = rawContent || '';
  const toolCalls: AzureFoundryToolCall[] = [];
  let rawHarmonyLeak = false;

  const harmonyToolRegex =
    /(?:<\|start\|>assistant)?(?:<\|channel\|>[a-zA-Z0-9_]+)?\s*(?:<\|constrain\|>[a-zA-Z0-9_]+)?\s*to=functions\.([a-zA-Z0-9_]+)[\s\S]*?<\|message\|>([\s\S]*?)<\|call\|>/gi;
  let hMatch: RegExpExecArray | null;
  while ((hMatch = harmonyToolRegex.exec(content)) !== null) {
    rawHarmonyLeak = true;
    const fnName = hMatch[1].trim();
    const rawArgs = hMatch[2].trim();
    toolCalls.push({
      id: `call_harmony_${Date.now()}_${toolCalls.length}`,
      name: fnName,
      args: parseJsonSafe(rawArgs),
    });
  }
  if (toolCalls.length > 0) {
    content = content.replace(harmonyToolRegex, '');
  }

  const xmlBlockRegex = /<tool_call>([\s\S]*?)<\/tool_call>/gi;
  let xMatch: RegExpExecArray | null;
  while ((xMatch = xmlBlockRegex.exec(content)) !== null) {
    rawHarmonyLeak = true;
    const body = xMatch[1].trim();
    const fnTagMatch = body.match(/<function=([a-zA-Z0-9_]+)>([\s\S]*?)<\/function>/i);
    if (fnTagMatch) {
      const fnName = fnTagMatch[1].trim();
      const inner = fnTagMatch[2];
      const args: Record<string, any> = {};
      const paramRegex = /<parameter=([a-zA-Z0-9_]+)>([\s\S]*?)<\/parameter>/gi;
      let pMatch: RegExpExecArray | null;
      while ((pMatch = paramRegex.exec(inner)) !== null) {
        args[pMatch[1].trim()] = pMatch[2].trim();
      }
      toolCalls.push({
        id: `call_xml_${Date.now()}_${toolCalls.length}`,
        name: fnName,
        args,
      });
    } else {
      const parsed = parseJsonSafe(body);
      if (parsed.name) {
        const args =
          typeof parsed.arguments === 'string'
            ? parseJsonSafe(parsed.arguments)
            : typeof parsed.arguments === 'object' && parsed.arguments !== null
            ? parsed.arguments
            : parsed.args || {};
        toolCalls.push({
          id: `call_xml_${Date.now()}_${toolCalls.length}`,
          name: String(parsed.name),
          args,
        });
      }
    }
  }
  if (toolCalls.length > 0) {
    content = content.replace(/<tool_call>[\s\S]*?<\/tool_call>/gi, '');
  }

  return {
    cleanedContent: stripHarmonyReasoning(content),
    toolCalls,
    rawHarmonyLeak,
  };
}

function parseRetryDelayMs(res: Response, attempt: number): number {
  const retryAfter = res.headers.get('retry-after');
  if (retryAfter) {
    const secs = Number(retryAfter);
    if (Number.isFinite(secs) && secs >= 0) {
      return Math.min(30000, Math.max(500, secs * 1000));
    }
    const targetMs = Date.parse(retryAfter);
    if (Number.isFinite(targetMs)) {
      return Math.min(30000, Math.max(500, targetMs - Date.now()));
    }
  }
  return Math.min(15000, 1000 * Math.pow(2, attempt)) + Math.floor(Math.random() * 250);
}

function adaptPayloadOn400(payload: Record<string, any>, errorText: string): Record<string, any> | null {
  const lower = errorText.toLowerCase();
  const next = { ...payload };
  let modified = false;

  if (next.max_completion_tokens !== undefined && (lower.includes('max_completion_tokens') || lower.includes('unsupported'))) {
    next.max_tokens = next.max_completion_tokens;
    delete next.max_completion_tokens;
    modified = true;
  }
  if (next.reasoning_effort !== undefined && (lower.includes('reasoning_effort') || lower.includes('unsupported') || lower.includes('unknown'))) {
    delete next.reasoning_effort;
    modified = true;
  }
  if (next.temperature !== undefined && (lower.includes('temperature') || lower.includes('unsupported'))) {
    delete next.temperature;
    modified = true;
  }
  if (next.stream_options !== undefined && lower.includes('stream_options')) {
    delete next.stream_options;
    modified = true;
  }

  if (!modified) {
    if (next.reasoning_effort !== undefined) {
      delete next.reasoning_effort;
      modified = true;
    }
    if (next.temperature !== undefined) {
      delete next.temperature;
      modified = true;
    }
  }

  return modified ? next : null;
}

async function fetchAzureWithRetry(
  endpoint: string,
  apiKey: string,
  initialPayload: Record<string, any>,
  signal?: AbortSignal
): Promise<Response> {
  let payload = { ...initialPayload };
  let adapted400 = false;

  for (let attempt = 0; attempt <= MAX_RETRIES; attempt++) {
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: getAzureFoundryHeaders(apiKey),
      body: JSON.stringify(payload),
      signal,
    });

    if (res.ok) {
      return res;
    }

    if ((res.status === 429 || res.status === 503) && attempt < MAX_RETRIES) {
      const delayMs = parseRetryDelayMs(res, attempt);
      await new Promise((r) => setTimeout(r, delayMs));
      continue;
    }

    if (res.status === 400 && !adapted400) {
      const errorText = await res.text().catch(() => '');
      const fallbackPayload = adaptPayloadOn400(payload, errorText);
      if (fallbackPayload) {
        payload = fallbackPayload;
        adapted400 = true;
        continue;
      }
      throw new Error(`Azure Foundry API error 400: ${errorText}`);
    }

    const errorText = await res.text().catch(() => '');
    throw new Error(`Azure Foundry API error ${res.status}: ${errorText}`);
  }

  throw new Error('Azure Foundry API error: exceeded maximum retry attempts.');
}

export async function azureFoundryChatCompletion(
  params: AzureFoundryCompletionParams
): Promise<AzureFoundryCompletionResult> {
  const startTime = Date.now();
  const apiKey = getAzureFoundryApiKey();
  const endpoint = normalizeAzureFoundryEndpoint();
  const model = params.model || getAzureFoundryModel();

  const formattedMessages: AzureFoundryMessage[] = [];
  if (params.systemPrompt) {
    formattedMessages.push({ role: 'system', content: params.systemPrompt });
  }
  formattedMessages.push(...params.messages);

  const formattedTools = convertGeminiToolsToOpenAI(params.tools);

  const payload: Record<string, any> = {
    model,
    messages: formattedMessages,
  };

  if (params.temperature !== undefined) {
    payload.temperature = params.temperature;
  } else {
    payload.temperature = 0.1;
  }

  const reasoningEffort = params.reasoning_effort ?? getAzureReasoningEffort();
  if (reasoningEffort) {
    payload.reasoning_effort = reasoningEffort;
  }

  const maxCompletionTokens = params.max_completion_tokens ?? params.max_tokens;
  if (maxCompletionTokens !== undefined) {
    payload.max_completion_tokens = maxCompletionTokens;
  }

  if (formattedTools && formattedTools.length > 0) {
    payload.tools = formattedTools;
    payload.tool_choice = 'auto';
  }

  const res = await fetchAzureWithRetry(endpoint, apiKey, payload, params.signal);
  const json = await res.json();
  const choice = json.choices?.[0];
  const message = choice?.message;

  const rawContent = typeof message?.content === 'string' ? message.content : '';
  const toolCalls: AzureFoundryToolCall[] = [];

  if (Array.isArray(message?.tool_calls)) {
    for (const tc of message.tool_calls) {
      if (!tc.function) continue;
      let args: Record<string, any> = {};
      if (typeof tc.function.arguments === 'string') {
        args = parseJsonSafe(tc.function.arguments);
      } else if (typeof tc.function.arguments === 'object' && tc.function.arguments !== null) {
        args = tc.function.arguments;
      }
      toolCalls.push({
        id: tc.id || `call_${Date.now()}_${toolCalls.length}`,
        name: tc.function.name,
        args,
      });
    }
  }

  let finalContent = stripHarmonyReasoning(rawContent);
  let rawHarmonyLeak = false;

  if (toolCalls.length === 0 && rawContent) {
    const fallback = extractFallbackToolCalls(rawContent);
    if (fallback.toolCalls.length > 0) {
      toolCalls.push(...fallback.toolCalls);
      finalContent = fallback.cleanedContent;
      rawHarmonyLeak = fallback.rawHarmonyLeak;
    }
  }

  return {
    content: finalContent,
    toolCalls,
    usage: normalizeAzureUsage(json.usage),
    latencyMs: Date.now() - startTime,
    rawHarmonyLeak,
  };
}

class HarmonyStreamFilter {
  private buffer = '';
  private inAnalysis = false;

  push(chunk: string): string {
    this.buffer += chunk;
    let output = '';

    while (this.buffer.length > 0) {
      if (this.inAnalysis) {
        const finalIdx = this.buffer.indexOf('<|channel|>final<|message|>');
        const endIdx = this.buffer.indexOf('<|end|>');
        const callIdx = this.buffer.indexOf('<|call|>');
        const stopCandidates = [
          finalIdx !== -1 ? { idx: finalIdx, len: '<|channel|>final<|message|>'.length } : null,
          endIdx !== -1 ? { idx: endIdx, len: '<|end|>'.length } : null,
          callIdx !== -1 ? { idx: callIdx, len: '<|call|>'.length } : null,
        ].filter(Boolean) as Array<{ idx: number; len: number }>;

        if (stopCandidates.length > 0) {
          stopCandidates.sort((a, b) => a.idx - b.idx);
          const first = stopCandidates[0];
          this.buffer = this.buffer.slice(first.idx + first.len);
          this.inAnalysis = false;
          continue;
        }
        const keepTail = 32;
        if (this.buffer.length > keepTail) {
          this.buffer = this.buffer.slice(-keepTail);
        }
        break;
      }

      const tagIdx = this.buffer.indexOf('<|');
      if (tagIdx === -1) {
        output += this.buffer;
        this.buffer = '';
        break;
      }

      if (tagIdx > 0) {
        output += this.buffer.slice(0, tagIdx);
        this.buffer = this.buffer.slice(tagIdx);
      }

      if (
        this.buffer.startsWith('<|channel|>analysis<|message|>') ||
        this.buffer.startsWith('<|channel|>commentary')
      ) {
        const msgIdx = this.buffer.indexOf('<|message|>');
        if (msgIdx !== -1) {
          this.buffer = this.buffer.slice(msgIdx + '<|message|>'.length);
          this.inAnalysis = true;
          continue;
        }
        if (this.buffer.length < 64) {
          break;
        }
      }

      const closeTagIdx = this.buffer.indexOf('|>');
      if (closeTagIdx === -1) {
        if (this.buffer.length > 64) {
          output += this.buffer.slice(0, 1);
          this.buffer = this.buffer.slice(1);
        } else {
          break;
        }
      } else {
        const fullTag = this.buffer.slice(0, closeTagIdx + 2);
        if (fullTag === '<|start|>') {
          const afterStart = this.buffer.slice(closeTagIdx + 2);
          const roleMatch = afterStart.match(/^(assistant|user|system)/i);
          if (!roleMatch && afterStart.length < 12) {
            break;
          }
          this.buffer = roleMatch ? afterStart.slice(roleMatch[0].length) : afterStart;
          continue;
        }
        if (fullTag === '<|channel|>') {
          const nextMsg = this.buffer.indexOf('<|message|>');
          if (nextMsg === -1) {
            if (this.buffer.length < 64) {
              break;
            }
          } else {
            const channelHeader = this.buffer.slice(0, nextMsg + '<|message|>'.length);
            if (channelHeader.includes('analysis') || channelHeader.includes('commentary')) {
              this.buffer = this.buffer.slice(channelHeader.length);
              this.inAnalysis = true;
              continue;
            }
            this.buffer = this.buffer.slice(channelHeader.length);
            continue;
          }
        }
        this.buffer = this.buffer.slice(closeTagIdx + 2);
      }
    }

    return output;
  }

  flush(): string {
    if (this.inAnalysis) {
      this.buffer = '';
      return '';
    }
    const remaining = stripHarmonyReasoning(this.buffer);
    this.buffer = '';
    return remaining;
  }
}

export async function* azureFoundryChatStream(
  params: AzureFoundryStreamParams
): AsyncGenerator<string, { usage?: AzureFoundryUsage; latencyMs: number }, void> {
  const startTime = Date.now();
  const apiKey = getAzureFoundryApiKey();
  const endpoint = normalizeAzureFoundryEndpoint();
  const model = params.model || getAzureFoundryModel();

  const formattedMessages: AzureFoundryMessage[] = [];
  if (params.systemPrompt) {
    formattedMessages.push({ role: 'system', content: params.systemPrompt });
  }
  formattedMessages.push(...params.messages);

  const payload: Record<string, any> = {
    model,
    messages: formattedMessages,
    temperature: params.temperature ?? 0.2,
    stream: true,
    stream_options: { include_usage: true },
  };

  const reasoningEffort = params.reasoning_effort ?? getAzureReasoningEffort();
  if (reasoningEffort) {
    payload.reasoning_effort = reasoningEffort;
  }

  const maxCompletionTokens = params.max_completion_tokens ?? params.max_tokens;
  if (maxCompletionTokens !== undefined) {
    payload.max_completion_tokens = maxCompletionTokens;
  }

  const res = await fetchAzureWithRetry(endpoint, apiKey, payload, params.signal);

  if (!res.body) {
    throw new Error('Azure Foundry streaming response has no body.');
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  const filter = new HarmonyStreamFilter();
  let sseBuffer = '';
  let finalUsage: any = undefined;

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;

      sseBuffer += decoder.decode(value, { stream: true });
      const lines = sseBuffer.split('\n');
      sseBuffer = lines.pop() || '';

      for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed || !trimmed.startsWith('data:')) continue;
        const dataStr = trimmed.slice(5).trim();
        if (dataStr === '[DONE]') continue;

        try {
          const parsed = JSON.parse(dataStr);
          if (parsed.usage) {
            finalUsage = parsed.usage;
          }
          const delta = parsed.choices?.[0]?.delta;
          if (delta?.content && typeof delta.content === 'string') {
            const cleanChunk = filter.push(delta.content);
            if (cleanChunk) {
              yield cleanChunk;
            }
          }
        } catch {}
      }
    }

    const tail = filter.flush();
    if (tail) {
      yield tail;
    }
  } finally {
    reader.releaseLock();
  }

  const normalizedUsage = finalUsage ? normalizeAzureUsage(finalUsage) : undefined;
  if (normalizedUsage && params.onUsage) {
    params.onUsage(normalizedUsage);
  }

  return {
    usage: normalizedUsage,
    latencyMs: Date.now() - startTime,
  };
}
