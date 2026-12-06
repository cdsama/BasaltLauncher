using System;
using System.Diagnostics;
using System.IO;

internal static class UpdateHost
{
    private static int Main(string[] arguments)
    {
        if (arguments.Length != 2 || !Path.IsPathRooted(arguments[0]) || !Path.IsPathRooted(arguments[1]) ||
            arguments[0].Contains("\"") || arguments[1].Contains("\""))
            return 2;

        string script = arguments[0];
        string plan = arguments[1];
        try
        {
            string shell = Path.Combine(Environment.SystemDirectory, "WindowsPowerShell", "v1.0", "powershell.exe");
            var settings = new ProcessStartInfo(shell)
            {
                UseShellExecute = false,
                CreateNoWindow = true,
                WorkingDirectory = Path.GetDirectoryName(Path.GetDirectoryName(plan)),
                Arguments = "-NoProfile -NonInteractive -ExecutionPolicy Bypass -File \"" + script + "\" -Plan \"" + plan + "\""
            };
            using (Process.Start(settings)) { }
            return 0;
        }
        catch (Exception error)
        {
            File.WriteAllText(Path.Combine(Path.GetDirectoryName(plan), "host-error.txt"), error.Message);
            return 1;
        }
    }
}
