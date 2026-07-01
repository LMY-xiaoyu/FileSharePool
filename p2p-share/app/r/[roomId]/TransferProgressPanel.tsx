"use client";

interface TransferProgressPanelProps {
  transferProgress: Map<string, any>;
  formatSpeed: (bytesPerSecond: number) => string;
  compact?: boolean;
  onClear?: () => void;
}

export default function TransferProgressPanel({
  transferProgress,
  formatSpeed,
  compact = false,
  onClear,
}: TransferProgressPanelProps) {
  const downloads = Array.from(transferProgress.entries()).filter(([key]) =>
    key.startsWith("download-")
  );

  if (downloads.length === 0) return null;

  return (
    <section className="bg-white rounded-xl sm:rounded-2xl shadow-sm sm:shadow-lg p-3 sm:p-6">
      <div className="flex items-center justify-between gap-3 mb-3 sm:mb-4">
        <h3 className="text-base sm:text-lg font-semibold text-gray-900">
          传输状态
        </h3>
        {onClear && (
          <button
            type="button"
            onClick={onClear}
            className="text-xs sm:text-sm text-gray-600 hover:text-red-600 bg-gray-100 hover:bg-red-50 px-2.5 py-1.5 rounded-lg transition-colors"
          >
            清空
          </button>
        )}
      </div>

      <div className="space-y-4 sm:space-y-6">
        {downloads.map(([key, progress]) => {
          const fileId = key.replace("download-", "");
          const isCompleted = progress.status === "completed";

          return (
            <div key={key} className="space-y-2 sm:space-y-3">
              <div className="flex items-start justify-between gap-3">
                <div className="break-all min-w-0">
                  <span className="font-medium text-gray-700 text-sm sm:text-base">
                    文件：
                  </span>
                  <span className="text-gray-900 text-sm sm:text-base">
                    {progress.fileName || fileId.slice(0, 8)}
                  </span>
                </div>
                {isCompleted && (
                  <span className="flex-shrink-0 text-xs bg-green-100 text-green-800 px-2 py-1 rounded-full">
                    已完成
                  </span>
                )}
              </div>

              {!isCompleted && (
                <div>
                  <div className="flex justify-between text-xs sm:text-sm mb-1">
                    <span className="text-gray-900 font-mono">下载</span>
                    <span className="text-gray-900 font-mono">
                      {progress.percentage.toFixed(1)}%
                    </span>
                  </div>
                  <div className="w-full bg-gray-200 rounded-full h-2">
                    <div
                      className="bg-green-600 h-2 rounded-full transition-all duration-300"
                      style={{ width: `${progress.percentage}%` }}
                    />
                  </div>
                  {progress.eta && (
                    <div
                      className={`text-xs text-gray-500 mt-1 ${
                        compact ? "space-y-1" : "flex justify-between gap-3"
                      }`}
                    >
                      <span>预计剩余时间：{progress.eta}</span>
                      {progress.speed > 0 && (
                        <span>速度：{formatSpeed(progress.speed)}</span>
                      )}
                    </div>
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </section>
  );
}
