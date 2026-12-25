export function PipelineDiagram({ activeStage }: { activeStage?: string | null }) {
  const nodes = [
    { id: 'literature', num: '01', title: 'ArXiv Scraper', sub: 'Atom XML feed' },
    { id: 'hypothesis', num: '02', title: 'Hypothesis Engine', sub: 'Multimodal LLM' },
    { id: 'sandbox', num: '03', title: 'Python Sandbox', sub: 'AST-isolated exec' },
    { id: 'rl', num: '04', title: 'RL Policy Critic', sub: 'UCB1 & Softmax' },
    { id: 'manuscript', num: '05', title: 'Research Draft', sub: 'Cited synthesis' },
  ];

  return (
    <div className="border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 rounded-md p-5">
      <div className="flex items-center justify-between mb-3">
        <span className="text-xs font-medium text-slate-600 dark:text-slate-400">
          Autonomous discovery loop architecture
        </span>
        <span className="text-xs font-mono text-slate-400">Closed-loop RL feedback</span>
      </div>
      <div className="w-full overflow-x-auto">
        <svg
          viewBox="0 0 880 148"
          className="w-full min-w-[680px] h-auto"
          role="img"
          aria-label="Closed-loop scientific discovery pipeline from ArXiv scraping through Hypothesis Engine, Python Sandbox, RL Policy Critic, and Research Draft with feedback arc from RL Policy Critic back to Hypothesis Engine."
        >
          <defs>
            <marker
              id="arrow-slate"
              viewBox="0 0 10 10"
              refX="8"
              refY="5"
              markerWidth="6"
              markerHeight="6"
              orient="auto-start-reverse"
            >
              <path d="M 0 1.5 L 8.5 5 L 0 8.5 z" fill="#64748b" />
            </marker>
            <marker
              id="arrow-blue"
              viewBox="0 0 10 10"
              refX="8"
              refY="5"
              markerWidth="6"
              markerHeight="6"
              orient="auto-start-reverse"
            >
              <path d="M 0 1.5 L 8.5 5 L 0 8.5 z" fill="#1d4ed8" />
            </marker>
          </defs>

          {/* Forward arrows */}
          {[0, 1, 2, 3].map((i) => {
            const x1 = 152 + i * 176;
            const x2 = x1 + 24;
            return (
              <line
                key={i}
                x1={x1}
                y1={56}
                x2={x2}
                y2={56}
                stroke="#94a3b8"
                strokeWidth="1.5"
                markerEnd="url(#arrow-slate)"
              />
            );
          })}

          {/* Closed-loop feedback arc from RL Critic (node 3) back to Hypothesis Engine (node 1) */}
          <path
            d="M 604 92 L 604 124 L 252 124 L 252 94"
            fill="none"
            stroke="#1d4ed8"
            strokeWidth="1.4"
            strokeDasharray="4 4"
            markerEnd="url(#arrow-blue)"
          />
          <rect x="348" y="114" width="160" height="20" rx="3" fill="#eff6ff" />
          <text
            x="428"
            y="128"
            textAnchor="middle"
            fontSize="10"
            fontFamily="IBM Plex Mono, monospace"
            fill="#1d4ed8"
          >
            Reward update · next action
          </text>

          {/* Nodes */}
          {nodes.map((n, i) => {
            const x = 12 + i * 176;
            const isActive = activeStage === n.id;
            return (
              <g key={n.id} transform={`translate(${x}, 20)`}>
                <rect
                  width="140"
                  height="72"
                  rx="4"
                  fill={isActive ? '#eff6ff' : '#f8fafc'}
                  stroke={isActive ? '#1d4ed8' : '#cbd5e1'}
                  strokeWidth={isActive ? 1.8 : 1}
                />
                <text
                  x="14"
                  y="24"
                  fontSize="10"
                  fontFamily="IBM Plex Mono, monospace"
                  fill={isActive ? '#1d4ed8' : '#64748b'}
                >
                  {n.num}
                </text>
                <text
                  x="14"
                  y="44"
                  fontSize="12.5"
                  fontWeight="600"
                  fontFamily="IBM Plex Sans, sans-serif"
                  fill="#0f172a"
                >
                  {n.title}
                </text>
                <text
                  x="14"
                  y="60"
                  fontSize="10.5"
                  fontFamily="IBM Plex Sans, sans-serif"
                  fill="#64748b"
                >
                  {n.sub}
                </text>
              </g>
            );
          })}
        </svg>
      </div>
    </div>
  );
}
