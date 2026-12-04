import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import ReactMarkdown from 'react-markdown';
import { fetchUsers, sendMessage, type DemoUser } from './api';
import { describeEvent, formatTime, type TraceEvent } from './trace-format';

interface Message {
	id: string;
	role: 'user' | 'assistant' | 'error';
	text: string;
	trace: TraceEvent[];
}

const EXAMPLES = [
	'My VPN keeps disconnecting. What can I do?',
	'How many vacation days do I get?',
	'Is the VPN down right now? Also, how long is parental leave?',
	'Please reset my password.',
];

const ROLE_HINT: Record<string, string> = {
	employee:
		'Can ask IT and HR questions. Cannot request IT administration actions such as password resets.',
	it_admin:
		'Can ask IT and HR questions and request IT administration actions such as password resets.',
};

const MAX_LENGTH = 2000;

function SparkleIcon({ className }: { className?: string }) {
	return (
		<svg
			viewBox="0 0 24 24"
			fill="none"
			stroke="currentColor"
			strokeWidth={2}
			strokeLinecap="round"
			strokeLinejoin="round"
			className={className}
			aria-hidden="true"
		>
			<path d="M9.94 15.5a2 2 0 0 0-1.44-1.44L2.37 12.48a.5.5 0 0 1 0-.96l6.13-1.58A2 2 0 0 0 9.94 8.5l1.58-6.13a.5.5 0 0 1 .96 0l1.58 6.13a2 2 0 0 0 1.44 1.44l6.13 1.58a.5.5 0 0 1 0 .96l-6.13 1.58a2 2 0 0 0-1.44 1.44l-1.58 6.13a.5.5 0 0 1-.96 0z" />
			<path d="M20 3v4" />
			<path d="M22 5h-4" />
			<path d="M4 17v2" />
			<path d="M5 18H3" />
		</svg>
	);
}

function SendIcon({ className }: { className?: string }) {
	return (
		<svg
			viewBox="0 0 24 24"
			fill="none"
			stroke="currentColor"
			strokeWidth={2}
			strokeLinecap="round"
			strokeLinejoin="round"
			className={className}
			aria-hidden="true"
		>
			<path d="M14.5 21.7a.5.5 0 0 0 .95-.02l6.5-19a.5.5 0 0 0-.63-.63l-19 6.5a.5.5 0 0 0-.02.95l7.93 3.18a2 2 0 0 1 1.11 1.11z" />
			<path d="m21.85 2.15-10.94 10.94" />
		</svg>
	);
}

function AlertIcon({ className }: { className?: string }) {
	return (
		<svg
			viewBox="0 0 24 24"
			fill="none"
			stroke="currentColor"
			strokeWidth={2}
			strokeLinecap="round"
			strokeLinejoin="round"
			className={className}
			aria-hidden="true"
		>
			<circle cx="12" cy="12" r="10" />
			<path d="M12 8v4" />
			<path d="M12 16h.01" />
		</svg>
	);
}

function ChevronIcon({ className }: { className?: string }) {
	return (
		<svg
			viewBox="0 0 24 24"
			fill="none"
			stroke="currentColor"
			strokeWidth={2}
			strokeLinecap="round"
			strokeLinejoin="round"
			className={className}
			aria-hidden="true"
		>
			<path d="m9 18 6-6-6-6" />
		</svg>
	);
}

function SelectChevron() {
	return (
		<svg
			viewBox="0 0 24 24"
			fill="none"
			stroke="currentColor"
			strokeWidth={2}
			strokeLinecap="round"
			strokeLinejoin="round"
			className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
			aria-hidden="true"
		>
			<path d="m6 9 6 6 6-6" />
		</svg>
	);
}

function AssistantAvatar() {
	return (
		<div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-indigo-500 to-violet-600 text-[11px] font-bold text-white shadow-sm shadow-indigo-200">
			BW
		</div>
	);
}

const AGENT_BADGE: Record<string, string> = {
	orchestrator: 'bg-sky-100 text-sky-700',
	it: 'bg-violet-100 text-violet-700',
	hr: 'bg-amber-100 text-amber-700',
};

function agentBadge(agent: string): string {
	return AGENT_BADGE[agent] ?? 'bg-slate-100 text-slate-600';
}

function eventTextClass(e: TraceEvent): string {
	switch (e.type) {
		case 'error':
			return 'text-rose-600';
		case 'delegation_started':
			return 'text-sky-600';
		case 'delegation_completed':
			return e.outcome === 'ok' ? 'text-emerald-600' : 'text-rose-600';
		case 'skill_loaded':
			return 'text-violet-600';
		case 'tool_call':
			if (e.outcome === 'error') return 'text-rose-600';
			if (e.outcome === 'denied') return 'text-amber-600';
			return 'text-slate-500';
		case 'permission_decision':
			return e.allowed === true ? 'text-emerald-600' : 'text-amber-600';
		default:
			return 'text-slate-500';
	}
}

function TraceView({ events }: { events: TraceEvent[] }) {
	if (events.length === 0) return null;
	return (
		<details className="group mt-3 rounded-lg border border-slate-200 bg-slate-50/70">
			<summary className="flex cursor-pointer select-none items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-500 transition hover:text-slate-700">
				<ChevronIcon className="h-3.5 w-3.5 transition-transform group-open:rotate-90" />
				Execution trace
				<span className="ml-auto rounded-full bg-slate-200/70 px-2 py-0.5 text-[10px] font-semibold text-slate-500">
					{events.length}
				</span>
			</summary>
			<ul className="space-y-1 border-t border-slate-200/70 px-3 py-2 font-mono text-[11px]">
				{events.map((e, i) => (
					<li key={i} className="flex items-baseline gap-2">
						<span className="shrink-0 text-slate-400">{formatTime(e.ts)}</span>
						<span
							className={`shrink-0 rounded px-1 py-px text-[9px] font-bold uppercase tracking-wide ${agentBadge(e.agent)}`}
						>
							{e.agent}
						</span>
						<span className={eventTextClass(e)}>{describeEvent(e)}</span>
					</li>
				))}
			</ul>
		</details>
	);
}

const MARKDOWN_CLASSES =
	'[&_ol]:list-decimal [&_ol]:pl-5 [&_p+p]:mt-2 [&_strong]:font-semibold [&_ul]:list-disc [&_ul]:pl-5 [&_li+li]:mt-1 [&_code]:rounded [&_code]:bg-slate-100 [&_code]:px-1 [&_code]:py-0.5 [&_code]:font-mono [&_code]:text-[0.85em]';

function MessageBubble({ message }: { message: Message }) {
	if (message.role === 'user') {
		return (
			<div className="flex justify-end">
				<div className="max-w-[85%] whitespace-pre-wrap rounded-2xl rounded-br-md bg-slate-900 px-4 py-2.5 text-sm leading-relaxed text-white shadow-sm">
					{message.text}
				</div>
			</div>
		);
	}

	if (message.role === 'error') {
		return (
			<div className="flex gap-3">
				<AssistantAvatar />
				<div className="max-w-[85%] rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800 shadow-sm">
					<div className="flex items-start gap-2">
						<AlertIcon className="mt-0.5 h-4 w-4 shrink-0 text-rose-500" />
						<span>{message.text}</span>
					</div>
					<TraceView events={message.trace} />
				</div>
			</div>
		);
	}

	return (
		<div className="flex gap-3">
			<AssistantAvatar />
			<div className="max-w-[85%] rounded-2xl rounded-tl-md border border-slate-200 bg-white px-4 py-3 text-sm leading-relaxed text-slate-800 shadow-sm">
				<div className={MARKDOWN_CLASSES}>
					<ReactMarkdown>{message.text}</ReactMarkdown>
				</div>
				<TraceView events={message.trace} />
			</div>
		</div>
	);
}

function TypingIndicator() {
	return (
		<div className="flex gap-3" role="status" aria-label="Assistant is working">
			<AssistantAvatar />
			<div className="flex items-center gap-1.5 rounded-2xl rounded-tl-md border border-slate-200 bg-white px-4 py-3.5 shadow-sm">
				<span className="typing-dot h-2 w-2 rounded-full bg-slate-400" />
				<span className="typing-dot h-2 w-2 rounded-full bg-slate-400" />
				<span className="typing-dot h-2 w-2 rounded-full bg-slate-400" />
			</div>
		</div>
	);
}

export default function App() {
	const [users, setUsers] = useState<DemoUser[]>([]);
	const [usersError, setUsersError] = useState(false);
	const [userId, setUserId] = useState('');
	const [sessionId, setSessionId] = useState(() => crypto.randomUUID());
	const [messages, setMessages] = useState<Message[]>([]);
	const [input, setInput] = useState('');
	const [pending, setPending] = useState(false);
	const bottomRef = useRef<HTMLDivElement>(null);

	useEffect(() => {
		fetchUsers()
			.then((list) => {
				setUsers(list);
				setUserId(list[0]?.userId ?? '');
			})
			.catch(() => setUsersError(true));
	}, []);

	useEffect(() => {
		bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
	}, [messages, pending]);

	const currentUser = users.find((u) => u.userId === userId);
	const roleBadge =
		currentUser?.role === 'it_admin'
			? 'bg-violet-100 text-violet-700'
			: 'bg-sky-100 text-sky-700';

	function switchUser(next: string) {
		// A different user gets a fresh session, because permissions are per user.
		setUserId(next);
		setSessionId(crypto.randomUUID());
		setMessages([]);
	}

	async function submit() {
		const text = input.trim();
		if (!text || pending || !userId) return;
		setInput('');
		setMessages((prev) => [
			...prev,
			{ id: crypto.randomUUID(), role: 'user', text, trace: [] },
		]);
		setPending(true);
		const result = await sendMessage(userId, sessionId, text);
		setMessages((prev) => [
			...prev,
			{
				id: crypto.randomUUID(),
				role: result.ok ? 'assistant' : 'error',
				text: result.ok ? result.text : result.message,
				trace: result.trace,
			},
		]);
		setPending(false);
	}

	function onKeyDown(e: KeyboardEvent<HTMLTextAreaElement>) {
		if (e.key === 'Enter' && !e.shiftKey) {
			e.preventDefault();
			void submit();
		}
	}

	return (
		<div className="flex h-dvh flex-col bg-slate-100 text-slate-900">
			<header className="sticky top-0 z-10 border-b border-slate-200/70 bg-white/80 backdrop-blur">
				<div className="mx-auto flex max-w-3xl flex-wrap items-center justify-between gap-3 px-4 py-3">
					<div className="flex items-center gap-3">
						<div className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-indigo-500 to-violet-600 text-white shadow-md shadow-indigo-200">
							<SparkleIcon className="h-5 w-5" />
						</div>
						<div>
							<h1 className="text-sm font-semibold leading-tight text-slate-900">
								Brightwave Assistant
							</h1>
							<p className="text-xs text-slate-500">
								First-level IT &amp; HR support
							</p>
						</div>
					</div>
					<div className="flex items-center gap-3">
						{currentUser && (
							<span
								className={`rounded-full px-2.5 py-1 text-[11px] font-semibold capitalize ${roleBadge}`}
							>
								{currentUser.role.replace('_', ' ')}
							</span>
						)}
						<div className="relative">
							<select
								className="appearance-none rounded-full border border-slate-300 bg-white py-1.5 pl-3.5 pr-8 text-sm text-slate-700 shadow-sm outline-none transition focus:border-indigo-400 focus:ring-2 focus:ring-indigo-100 disabled:opacity-50"
								value={userId}
								disabled={pending || users.length === 0}
								onChange={(e) => switchUser(e.target.value)}
								aria-label="Demo user"
							>
								{users.map((u) => (
									<option key={u.userId} value={u.userId}>
										{u.name}
									</option>
								))}
							</select>
							<SelectChevron />
						</div>
					</div>
				</div>
				{currentUser && (
					<p className="mx-auto max-w-3xl px-4 pb-2 text-[11px] text-slate-400">
						{ROLE_HINT[currentUser.role] ?? ''}
					</p>
				)}
			</header>

			<main
				className="mx-auto w-full max-w-3xl flex-1 space-y-5 overflow-y-auto px-4 py-6"
				role="log"
				aria-live="polite"
			>
				{usersError && (
					<div
						role="alert"
						className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800"
					>
						<AlertIcon className="mt-0.5 h-4 w-4 shrink-0 text-rose-500" />
						<span>Could not load users. Is the API running on port 8787?</span>
					</div>
				)}

				{messages.length === 0 && !usersError && (
					<div className="flex flex-col items-center gap-5 py-8 text-center">
						<div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-gradient-to-br from-indigo-500 to-violet-600 shadow-lg shadow-indigo-200">
							<SparkleIcon className="h-7 w-7 text-white" />
						</div>
						<div>
							<h2 className="text-lg font-semibold text-slate-800">
								How can I help you today?
							</h2>
							<p className="mt-1 text-sm text-slate-500">
								Ask me anything about IT support or HR policies.
							</p>
						</div>
						<div className="grid w-full max-w-xl gap-2 sm:grid-cols-2">
							{EXAMPLES.map((example) => (
								<button
									key={example}
									type="button"
									className="rounded-xl border border-slate-200 bg-white px-4 py-3 text-left text-xs leading-relaxed text-slate-600 shadow-sm transition hover:border-indigo-300 hover:bg-indigo-50/50 hover:text-slate-800 hover:shadow"
									onClick={() => setInput(example)}
								>
									{example}
								</button>
							))}
						</div>
					</div>
				)}

				{messages.map((m) => (
					<MessageBubble key={m.id} message={m} />
				))}
				{pending && <TypingIndicator />}
				<div ref={bottomRef} />
			</main>

			<footer className="border-t border-slate-200/70 bg-white/80 px-4 py-3 backdrop-blur">
				<div className="mx-auto max-w-3xl">
					<div className="rounded-2xl border border-slate-300 bg-white shadow-sm transition focus-within:border-indigo-400 focus-within:ring-4 focus-within:ring-indigo-100">
						<textarea
							className="block w-full resize-none bg-transparent px-4 pb-1 pt-3 text-sm leading-relaxed outline-none placeholder:text-slate-400"
							rows={2}
							maxLength={MAX_LENGTH}
							placeholder="Type your question and press Enter"
							value={input}
							onChange={(e) => setInput(e.target.value)}
							onKeyDown={onKeyDown}
							aria-label="Message"
						/>
						<div className="flex items-center justify-between px-3 pb-2.5">
							<span className="text-[11px] text-slate-400">
								{input.length > 0
									? `${input.length}/${MAX_LENGTH}`
									: 'Enter to send · Shift+Enter for a new line'}
							</span>
							<button
								type="button"
								className="flex h-8 w-8 items-center justify-center rounded-full bg-slate-900 text-white shadow-sm transition hover:bg-indigo-600 disabled:cursor-not-allowed disabled:opacity-40"
								disabled={pending || input.trim() === '' || userId === ''}
								onClick={() => void submit()}
								aria-label="Send message"
							>
								<SendIcon className="h-4 w-4" />
							</button>
						</div>
					</div>
					<p className="mt-2 text-center text-[11px] text-slate-400">
						Demo user switcher, not real authentication. Sessions live in server
						memory and are lost on restart.
					</p>
				</div>
			</footer>
		</div>
	);
}
