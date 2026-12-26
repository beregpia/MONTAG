// Read-only inventory of conventional VST folders. Does not load plugins.
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;

public sealed class MontagVstEntry {
    public string name { get; set; }
    public string format { get; set; }
    public string location { get; set; }
}
public sealed class MontagVstInventoryResult {
    public string status { get; set; }
    public MontagVstEntry[] candidates { get; set; }
    public int directoriesChecked { get; set; }
    public int inaccessibleDirectories { get; set; }
    public bool incomplete { get; set; }
    public string message { get; set; }
}
public static class MontagVstInventory {
    sealed class Root {
        public string Path, Format, Label;
        public Root(string path, string format, string label) { Path = path; Format = format; Label = label; }
    }
    sealed class Node {
        public string Path; public int Depth; public Root Root;
        public Node(string path, int depth, Root root) { Path = path; Depth = depth; Root = root; }
    }
    static void AddRoot(List<Root> roots, Environment.SpecialFolder folder, string relative, string format, string label) {
        string basePath = Environment.GetFolderPath(folder);
        if (String.IsNullOrEmpty(basePath)) return;
        string path = System.IO.Path.Combine(basePath, relative);
        foreach (Root root in roots) if (String.Equals(root.Path, path, StringComparison.OrdinalIgnoreCase)) return;
        roots.Add(new Root(path, format, label));
    }
    public static MontagVstInventoryResult Scan() {
        var roots = new List<Root>();
        AddRoot(roots, Environment.SpecialFolder.CommonProgramFiles, "VST3", "VST3", "общая папка VST3");
        AddRoot(roots, Environment.SpecialFolder.CommonProgramFilesX86, "VST3", "VST3", "общая папка VST3 (x86)");
        AddRoot(roots, Environment.SpecialFolder.ProgramFiles, "VSTPlugins", "VST2-кандидат", "типовая папка VST2");
        AddRoot(roots, Environment.SpecialFolder.ProgramFilesX86, "VSTPlugins", "VST2-кандидат", "типовая папка VST2 (x86)");
        AddRoot(roots, Environment.SpecialFolder.ProgramFiles, @"Steinberg\VstPlugins", "VST2-кандидат", "папка Steinberg VST2");
        AddRoot(roots, Environment.SpecialFolder.ProgramFilesX86, @"Steinberg\VstPlugins", "VST2-кандидат", "папка Steinberg VST2 (x86)");
        var found = new List<MontagVstEntry>();
        var pending = new Queue<Node>();
        int visited = 0, examined = 0, inaccessible = 0;
        bool incomplete = false, truncated = false;
        var clock = Stopwatch.StartNew();
        foreach (Root root in roots) {
            try {
                if (!Directory.Exists(root.Path)) continue;
                if ((File.GetAttributes(root.Path) & FileAttributes.ReparsePoint) != 0) { incomplete = true; continue; }
                pending.Enqueue(new Node(root.Path, 0, root));
            } catch (IOException) { inaccessible++; } catch (UnauthorizedAccessException) { inaccessible++; } catch (System.Security.SecurityException) { inaccessible++; }
        }
        while (pending.Count > 0 && !truncated) {
            if (clock.ElapsedMilliseconds >= 12000 || visited >= 8000) { incomplete = true; truncated = true; break; }
            Node node = pending.Dequeue(); visited++;
            try {
                foreach (string entry in Directory.EnumerateFileSystemEntries(node.Path)) {
                    if (++examined > 100000 || clock.ElapsedMilliseconds >= 12000) { incomplete = true; truncated = true; break; }
                    FileAttributes attrs;
                    try { attrs = File.GetAttributes(entry); }
                    catch (IOException) { inaccessible++; continue; } catch (UnauthorizedAccessException) { inaccessible++; continue; } catch (System.Security.SecurityException) { inaccessible++; continue; }
                    if ((attrs & FileAttributes.ReparsePoint) != 0) { incomplete = true; continue; }
                    bool isDirectory = (attrs & FileAttributes.Directory) != 0;
                    bool match = node.Root.Format == "VST3" ? entry.EndsWith(".vst3", StringComparison.OrdinalIgnoreCase)
                        : !isDirectory && entry.EndsWith(".dll", StringComparison.OrdinalIgnoreCase);
                    if (match) {
                        if (found.Count >= 400) { incomplete = true; truncated = true; break; }
                        found.Add(new MontagVstEntry { name = Path.GetFileNameWithoutExtension(entry), format = node.Root.Format, location = node.Root.Label });
                    } else if (isDirectory) {
                        if (node.Depth >= 8) incomplete = true;
                        else pending.Enqueue(new Node(entry, node.Depth + 1, node.Root));
                    }
                }
            } catch (IOException) { inaccessible++; } catch (UnauthorizedAccessException) { inaccessible++; } catch (System.Security.SecurityException) { inaccessible++; }
        }
        found.Sort(delegate(MontagVstEntry a, MontagVstEntry b) { return StringComparer.OrdinalIgnoreCase.Compare(a.name, b.name); });
        return new MontagVstInventoryResult {
            status = "completed", candidates = found.ToArray(), directoriesChecked = visited,
            inaccessibleDirectories = inaccessible, incomplete = incomplete || inaccessible > 0,
            message = "Только имена файлов из стандартных папок. Это не список Cubase: пропущены другие пути и ссылки; VST2 DLL могут не быть плагинами. Не проверяются инструмент/эффект, лицензия, совместимость или звук."
        };
    }
}
