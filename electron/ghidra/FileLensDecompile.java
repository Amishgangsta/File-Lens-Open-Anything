// File Lens: decompile functions with Ghidra and write JSON.
// Arguments: <output.json> <base address the caller uses> <limit> [address ... | @file-of-addresses]
// With no addresses, decompiles every non-thunk function up to <limit>.
// Where Ghidra has no function at a requested address, one is created in memory
// (the project is opened read-only, so nothing is saved).
// Addresses in the output are translated back to the caller's base.
import ghidra.app.script.GhidraScript;
import ghidra.app.decompiler.*;
import ghidra.program.model.listing.*;
import ghidra.program.model.address.*;
import java.io.*;
import java.nio.charset.StandardCharsets;
import java.util.*;

public class FileLensDecompile extends GhidraScript {
  private static String esc(String s) {
    StringBuilder b = new StringBuilder();
    for (char c : s.toCharArray()) {
      if (c == '"' || c == '\\') b.append('\\').append(c);
      else if (c == '\n') b.append("\\n");
      else if (c == '\r') b.append("\\r");
      else if (c == '\t') b.append("\\t");
      else if (c < 0x20) b.append(String.format("\\u%04x", (int) c));
      else b.append(c);
    }
    return b.toString();
  }

  @Override
  public void run() throws Exception {
    String[] args = getScriptArgs();
    long base = currentProgram.getImageBase().getOffset();
    long callerBase = Long.decode(args[1]);
    int limit = Integer.parseInt(args[2]);
    AddressSpace space = currentProgram.getAddressFactory().getDefaultAddressSpace();
    List<Function> todo = new ArrayList<>();
    List<String> missing = new ArrayList<>();
    if (args.length > 3) {
      List<String> wanted = new ArrayList<>();
      for (int i = 3; i < args.length; i++) {
        if (args[i].startsWith("@")) {
          for (String line : java.nio.file.Files.readAllLines(java.nio.file.Paths.get(args[i].substring(1)))) if (!line.isBlank()) wanted.add(line.trim());
        } else wanted.add(args[i]);
      }
      Set<Address> seen = new HashSet<>();
      for (String w : wanted) {
        Address a = space.getAddress(base + Long.decode(w) - callerBase);
        Function f = getFunctionAt(a);
        if (f == null) f = getFunctionContaining(a);
        if (f == null) { try { f = createFunction(a, null); } catch (Exception e) { f = null; } }
        if (f == null || f.isExternal()) { missing.add(w); continue; }
        if (seen.add(f.getEntryPoint())) todo.add(f);
      }
    } else {
      for (Function f : currentProgram.getFunctionManager().getFunctions(true)) {
        if (f.isThunk() || f.isExternal()) continue;
        todo.add(f);
      }
    }
    int total = todo.size();
    DecompInterface d = new DecompInterface();
    d.openProgram(currentProgram);
    StringBuilder out = new StringBuilder();
    out.append("{\"ghidraImageBase\":\"0x").append(Long.toHexString(base)).append("\",\"totalFunctions\":").append(total).append(",\"limit\":").append(limit);
    out.append(",\"missing\":[");
    for (int i = 0; i < missing.size(); i++) out.append(i > 0 ? "," : "").append('"').append(esc(missing.get(i))).append('"');
    out.append("],\"functions\":[");
    int n = 0;
    for (Function f : todo) {
      if (n >= limit || monitor.isCancelled()) break;
      if (n > 0) out.append(',');
      n++;
      long entry = f.getEntryPoint().getOffset() - base + callerBase;
      out.append("{\"entry\":").append(entry).append(",\"name\":\"").append(esc(f.getName())).append('"');
      DecompileResults r = d.decompileFunction(f, 30, monitor);
      if (r == null || !r.decompileCompleted()) out.append(",\"error\":\"").append(esc(r == null ? "failed" : String.valueOf(r.getErrorMessage()))).append("\"}");
      else out.append(",\"code\":\"").append(esc(r.getDecompiledFunction().getC())).append("\"}");
      if (n % 50 == 0) println("FILELENS_PROGRESS " + n + "/" + Math.min(total, limit));
    }
    out.append("],\"decompiled\":").append(n).append('}');
    d.dispose();
    try (Writer w = new OutputStreamWriter(new FileOutputStream(args[0]), StandardCharsets.UTF_8)) { w.write(out.toString()); }
  }
}
