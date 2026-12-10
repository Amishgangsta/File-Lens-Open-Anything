type ErrorPanelProps = {
  message: string;
};

export function ErrorPanel({ message }: ErrorPanelProps) {
  return (
    <div className="rounded-lg border border-red-400/30 bg-red-950/40 p-4 text-sm text-red-200">
      {message}
    </div>
  );
}
