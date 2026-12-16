using System.Text;
using System.Xml;
using CubaseCompleteMcp.Core;

var directory = Path.Combine(Path.GetTempPath(), "montag-keycommands-test-" + Guid.NewGuid().ToString("N"));
Directory.CreateDirectory(directory);
var path = Path.Combine(directory, "Key Commands.xml");
try
{
    var xml = """
        <?xml version="1.0" encoding="utf-8"?>
        <KeyCommands><list name="Categories">
          <item><string name="Name" value="Edit"/><list name="Commands">
            <item><string name="Name" value="Undo"/></item>
            <item><string name="Name" value="&ETH;&aring;&acirc;"/></item>
            <item><string name="Name" value="A &amp; B"/></item>
            <item><string name="Name" value="Literal &amp;ETH;"/></item>
            <item><string name="Name" value="Note"/><string name="ignored" value="&foo;"/></item>
          </list></item>
          <item><string name="Name" value="&ETH; category"/><list name="Commands">
            <item><string name="Name" value="Danger"/></item>
          </list></item>
        </list></KeyCommands>
        """;
    File.WriteAllText(path, xml, new UTF8Encoding(false));
    var before = File.ReadAllBytes(path);
    var catalog = KeyCommandCatalog.Load(path);
    Check(before.SequenceEqual(File.ReadAllBytes(path)), "original file remains unchanged");
    Check(catalog.OmittedEntityNames == 2, "ambiguous command and category are reported");
    Check(catalog.Commands.Count == 4, "only unambiguous commands remain");
    Check(catalog.Find("Edit", "Undo") is not null, "ordinary command remains");
    Check(catalog.Find("Edit", "A & B") is not null, "standard XML amp entity remains");
    Check(catalog.Find("Edit", "Literal &ETH;") is not null, "escaped literal is not mistaken for an entity");
    Check(catalog.Find("Edit", "Note") is not null, "irrelevant entity does not hide the name");
    Check(catalog.Commands.All(c => !c.Name.Contains("MONTAG_UNKNOWN_ENTITY_", StringComparison.Ordinal)), "marker never becomes a command name");
    File.WriteAllText(path, "<KeyCommands><broken>", new UTF8Encoding(false));
    try { KeyCommandCatalog.Load(path); throw new Exception("malformed XML was accepted"); }
    catch (XmlException) { Console.WriteLine("PASS: malformed XML is rejected"); }
    File.WriteAllText(path, "<!DOCTYPE KeyCommands [<!ENTITY x SYSTEM 'file:///not-read'>]><KeyCommands/>", new UTF8Encoding(false));
    try { KeyCommandCatalog.Load(path); throw new Exception("DOCTYPE was accepted"); }
    catch (XmlException) { Console.WriteLine("PASS: DOCTYPE is rejected"); }
    Console.WriteLine("PROTOTYPE TESTS PASSED; Cubase integration is not tested.");
}
finally { Directory.Delete(directory, true); }

static void Check(bool value, string description)
{
    if (!value) throw new Exception("FAIL: " + description);
    Console.WriteLine("PASS: " + description);
}

namespace CubaseCompleteMcp.Core
{
    public sealed record KeyCommandDescriptor(string Id, string Category, string Name, int Index);
}
