type TabItem = {
  id: string;
  label: string;
};

type TabsProps = {
  tabs: TabItem[];
  activeTab: string;
  onChange: (tab: string) => void;
};

export function Tabs({ tabs, activeTab, onChange }: TabsProps) {
  return (
    <div className="flex flex-wrap gap-2 rounded-lg border border-slate-700 bg-slate-950 p-2">
      {tabs.map((tab) => (
        <button
          key={tab.id}
          className={`rounded-md border px-3 py-2 text-sm font-semibold transition ${
            activeTab === tab.id
              ? 'border-cyan-400/60 bg-cyan-400/10 text-cyan-200'
              : 'border-transparent text-slate-400 hover:bg-slate-800 hover:text-slate-100'
          }`}
          onClick={() => onChange(tab.id)}
          type="button"
        >
          {tab.label}
        </button>
      ))}
    </div>
  );
}
