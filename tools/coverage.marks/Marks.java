import com.sun.source.tree.*;
import com.sun.source.util.*;
import java.nio.file.*;
import java.util.*;
import javax.tools.*;

/** Puts a numbered mark in every branch of the Android app's code: Cov.at(n) says it ran. coverage.py runs it on a copy, with Java's own parser.
 *  java Marks.java <first number> <file>...   changes those files, and prints a line for each mark: number, tab, file, tab, line, tab, what's there */
public class Marks {
    static int n;
    static String text, file;
    static CompilationUnitTree unit;
    static SourcePositions at;
    static final StringBuilder says = new StringBuilder();
    record Put(int at, String what, boolean closes, int i) { }
    static List<Put> puts;

    static int from(Tree t) { return (int) at.getStartPosition(unit, t); }
    static int to(Tree t) { return (int) at.getEndPosition(unit, t); }
    static void add(int at, String what, boolean closes) { puts.add(new Put(at, what, closes, puts.size())); }
    static int mark(Tree t) {
        int a = from(t), e = text.indexOf('\n', a);
        says.append(n).append('\t').append(file).append('\t').append(unit.getLineMap().getLineNumber(a)).append('\t').append(text, a, Math.min(e < 0 ? text.length() : e, a + 90)).append('\n');
        return n++;
    }
    static boolean leaves(Tree t) { return t instanceof IfTree || t instanceof ForLoopTree || t instanceof EnhancedForLoopTree || t instanceof WhileLoopTree || t instanceof DoWhileLoopTree || t instanceof TryTree || t instanceof SwitchTree || t instanceof LabeledStatementTree || t instanceof SynchronizedTree; }
    static boolean first(Tree t) { return t instanceof ExpressionStatementTree s && s.getExpression() instanceof MethodInvocationTree m && m.getMethodSelect().toString().matches("super|this"); }
    static void list(List<? extends StatementTree> body) {
        Tree was = null;
        for (StatementTree s : body) {
            if (first(s) || s instanceof ClassTree || s instanceof EmptyStatementTree) continue;
            if (was == null || leaves(was)) add(from(s), "Cov.at(" + mark(s) + ");", false);
            was = s;
        }
    }
    static void one(StatementTree s) {
        if (s == null || s instanceof BlockTree) return;
        add(from(s), "{Cov.at(" + mark(s) + ");", false);
        add(to(s), "}", true);
    }

    public static void main(String[] a) throws Exception {
        n = Integer.parseInt(a[0]);
        JavaCompiler c = ToolProvider.getSystemJavaCompiler();
        StandardJavaFileManager fm = c.getStandardFileManager(null, null, null);
        for (int i = 1; i < a.length; i++) {
            Path p = Path.of(a[i]);
            text = Files.readString(p).replace("\r\n", "\n");
            Files.writeString(p, text);
            file = a[i];
            puts = new ArrayList<>();
            JavacTask task = (JavacTask) c.getTask(null, fm, null, List.of(), null, fm.getJavaFileObjects(p));
            unit = task.parse().iterator().next();
            at = Trees.instance(task).getSourcePositions();
            new TreeScanner<Void, Void>() {
                @Override public Void visitBlock(BlockTree t, Void v) { list(t.getStatements()); return super.visitBlock(t, v); }
                @Override public Void visitIf(IfTree t, Void v) { one(t.getThenStatement()); if (!(t.getElseStatement() instanceof IfTree)) one(t.getElseStatement()); return super.visitIf(t, v); }
                @Override public Void visitForLoop(ForLoopTree t, Void v) { one(t.getStatement()); return super.visitForLoop(t, v); }
                @Override public Void visitEnhancedForLoop(EnhancedForLoopTree t, Void v) { one(t.getStatement()); return super.visitEnhancedForLoop(t, v); }
                @Override public Void visitWhileLoop(WhileLoopTree t, Void v) { one(t.getStatement()); return super.visitWhileLoop(t, v); }
                @Override public Void visitDoWhileLoop(DoWhileLoopTree t, Void v) { one(t.getStatement()); return super.visitDoWhileLoop(t, v); }
                @Override public Void visitCase(CaseTree t, Void v) { if (t.getStatements() != null && !(t.getStatements().size() == 1 && t.getStatements().get(0) instanceof BlockTree)) list(t.getStatements()); return super.visitCase(t, v); }
                @Override public Void visitSwitch(SwitchTree t, Void v) { arrows(t.getCases(), ""); return super.visitSwitch(t, v); }
                @Override public Void visitSwitchExpression(SwitchExpressionTree t, Void v) { arrows(t.getCases(), "yield "); return super.visitSwitchExpression(t, v); }
                void arrows(List<? extends CaseTree> cases, String yield) { // case A -> something;
                    for (CaseTree k : cases) if (k.getBody() instanceof ExpressionTree e) { add(from(e), "{Cov.at(" + mark(e) + ");" + yield, false); add(text.indexOf(';', to(e)) + 1, "}", true); }
                }
                // the overload is Java's to choose: one for what gives a value, and one for what doesn't
                @Override public Void visitLambdaExpression(LambdaExpressionTree t, Void v) { if (t.getBody() instanceof ExpressionTree e) { add(from(e), "Cov.at(" + mark(e) + ",()->", false); add(to(e), ")", true); } return super.visitLambdaExpression(t, v); }
            }.scan(unit, null);
            puts.sort(Comparator.<Put>comparingInt(x -> x.at).thenComparing(x -> !x.closes).thenComparingInt(x -> x.i));
            StringBuilder out = new StringBuilder();
            int from = 0;
            for (Put x : puts) { out.append(text, from, x.at).append(x.what); from = x.at; }
            Files.writeString(p, out.append(text.substring(from)));
        }
        System.out.write(says.toString().getBytes("UTF-8"));
        System.out.flush();
    }
}
