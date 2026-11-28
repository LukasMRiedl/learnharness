using System;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Text;
using System.Windows.Forms;

internal static class Program
{
    [STAThread]
    private static void Main()
    {
        Application.EnableVisualStyles();
        Application.SetCompatibleTextRenderingDefault(false);

        DialogResult choice;
        using (var chooser = new Chooser())
        {
            choice = chooser.ShowDialog();
        }

        if (choice != DialogResult.Yes && choice != DialogResult.No)
            return;

        string mode = choice == DialogResult.Yes ? "Original" : "Fork";
        try
        {
            Launch(mode, AppDomain.CurrentDomain.BaseDirectory);
        }
        catch (Exception error)
        {
            MessageBox.Show(error.Message, "LearnHarness – " + mode, MessageBoxButtons.OK, MessageBoxIcon.Error);
        }
    }

    private static void Launch(string mode, string directory)
    {
        string script = Path.Combine(directory, "LearnHarness-Wechsel.ps1");
        if (!File.Exists(script))
            throw new FileNotFoundException("Das Startskript fehlt:\n" + script, script);

        var info = new ProcessStartInfo
        {
            FileName = Path.Combine(Environment.SystemDirectory, @"WindowsPowerShell\v1.0\powershell.exe"),
            Arguments = "-NoProfile -ExecutionPolicy Bypass -File \"" + script + "\" -Mode " + mode,
            WorkingDirectory = directory,
            UseShellExecute = false,
            CreateNoWindow = true,
            RedirectStandardError = true,
            StandardErrorEncoding = Encoding.UTF8
        };

        using (Process child = Process.Start(info))
        {
            string details = child.StandardError.ReadToEnd().Trim();
            child.WaitForExit();
            if (child.ExitCode != 0)
            {
                string message = "LearnHarness konnte nicht gestartet werden (Exitcode " + child.ExitCode + ").";
                if (details.Length > 0)
                    message += "\n\n" + details;
                throw new InvalidOperationException(message);
            }
        }
    }
}

internal sealed class Chooser : Form
{
    internal Chooser()
    {
        Text = "LearnHarness";
        StartPosition = FormStartPosition.CenterScreen;
        FormBorderStyle = FormBorderStyle.FixedDialog;
        MaximizeBox = false;
        MinimizeBox = false;
        AutoScaleMode = AutoScaleMode.Font;
        ClientSize = new Size(264, 88);

        var original = new Button
        {
            Text = "&Original",
            DialogResult = DialogResult.Yes,
            Location = new Point(12, 24),
            Size = new Size(114, 40),
            TabIndex = 0
        };
        var fork = new Button
        {
            Text = "&Fork",
            DialogResult = DialogResult.No,
            Location = new Point(138, 24),
            Size = new Size(114, 40),
            TabIndex = 1
        };

        Controls.Add(original);
        Controls.Add(fork);
    }

    protected override bool ProcessDialogKey(Keys keyData)
    {
        if (keyData != Keys.Escape)
            return base.ProcessDialogKey(keyData);

        DialogResult = DialogResult.Cancel;
        return true;
    }

    protected override bool ProcessCmdKey(ref Message message, Keys keyData)
    {
        if (keyData == Keys.O || keyData == Keys.F)
        {
            DialogResult = keyData == Keys.O ? DialogResult.Yes : DialogResult.No;
            return true;
        }
        return base.ProcessCmdKey(ref message, keyData);
    }
}
