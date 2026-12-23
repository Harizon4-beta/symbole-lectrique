package io.github.harizon4beta.schemelec;

import android.content.ContentProvider;
import android.content.ContentValues;
import android.content.Context;
import android.database.Cursor;
import android.database.MatrixCursor;
import android.net.Uri;
import android.os.ParcelFileDescriptor;
import android.provider.OpenableColumns;
import java.io.File;
import java.io.FileNotFoundException;
import java.util.List;

/** Prête un export, en lecture seule, à l'application que la personne vient de choisir. */
public final class ExportProvider extends ContentProvider {
    static Uri uri(Context c, File f) {
        return new Uri.Builder().scheme("content").authority(c.getPackageName() + ".exports").appendPath(f.getParentFile().getName()).appendPath(f.getName()).build();
    }

    private File file(Uri u) throws FileNotFoundException {
        List<String> s = u.getPathSegments();
        // Le numéro et le nom viennent d'une autre application : ils ne doivent désigner qu'un export existant.
        if (s.size() == 2 && s.get(0).matches("[0-9a-z]+")) {
            File[] all = new File(Bridge.folder(getContext()), s.get(0)).listFiles();
            if (all != null) for (File f : all) if (f.getName().equals(s.get(1))) return f;
        }
        throw new FileNotFoundException(u.toString());
    }

    @Override
    public boolean onCreate() {
        return true;
    }

    @Override
    public ParcelFileDescriptor openFile(Uri u, String mode) throws FileNotFoundException {
        if (!"r".equals(mode)) throw new SecurityException("Lecture seule");
        return ParcelFileDescriptor.open(file(u), ParcelFileDescriptor.MODE_READ_ONLY);
    }

    @Override
    public Cursor query(Uri u, String[] columns, String where, String[] args, String order) {
        try {
            File f = file(u);
            String[] want = columns == null ? new String[] {OpenableColumns.DISPLAY_NAME, OpenableColumns.SIZE} : columns;
            Object[] row = new Object[want.length];
            for (int i = 0; i < want.length; i++) row[i] = OpenableColumns.DISPLAY_NAME.equals(want[i]) ? f.getName() : OpenableColumns.SIZE.equals(want[i]) ? (Object) f.length() : null;
            MatrixCursor c = new MatrixCursor(want, 1);
            c.addRow(row);
            return c;
        } catch (FileNotFoundException e) {
            return null;
        }
    }

    @Override
    public String getType(Uri u) {
        String n = u.getLastPathSegment();
        switch (n == null ? "" : n.substring(n.lastIndexOf('.') + 1)) {
            case "pdf": return "application/pdf";
            case "png": return "image/png";
            case "svg": return "image/svg+xml";
            case "csv": return "text/csv";
            case "json": return "application/json";
            default: return "application/octet-stream";
        }
    }

    @Override
    public Uri insert(Uri u, ContentValues v) {
        throw new UnsupportedOperationException();
    }

    @Override
    public int delete(Uri u, String where, String[] args) {
        throw new UnsupportedOperationException();
    }

    @Override
    public int update(Uri u, ContentValues v, String where, String[] args) {
        throw new UnsupportedOperationException();
    }
}
