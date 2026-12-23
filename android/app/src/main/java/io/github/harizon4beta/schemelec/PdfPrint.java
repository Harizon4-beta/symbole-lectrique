package io.github.harizon4beta.schemelec;

import android.os.Bundle;
import android.os.CancellationSignal;
import android.os.ParcelFileDescriptor;
import android.print.PageRange;
import android.print.PrintAttributes;
import android.print.PrintDocumentAdapter;
import android.print.PrintDocumentInfo;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;

/** Remet au service d'impression un PDF déjà composé : il choisit l'imprimante et met à l'échelle. */
final class PdfPrint extends PrintDocumentAdapter {
    private final File pdf;

    PdfPrint(File pdf) {
        this.pdf = pdf;
    }

    @Override
    public void onLayout(PrintAttributes before, PrintAttributes now, CancellationSignal cancel, LayoutResultCallback done, Bundle extras) {
        if (cancel.isCanceled()) done.onLayoutCancelled();
        else done.onLayoutFinished(new PrintDocumentInfo.Builder(pdf.getName()).setContentType(PrintDocumentInfo.CONTENT_TYPE_DOCUMENT).build(), !now.equals(before));
    }

    @Override
    public void onWrite(PageRange[] pages, ParcelFileDescriptor to, CancellationSignal cancel, WriteResultCallback done) {
        try (InputStream in = new FileInputStream(pdf); OutputStream out = new FileOutputStream(to.getFileDescriptor())) {
            Bridge.pour(in, out);
            done.onWriteFinished(new PageRange[] {PageRange.ALL_PAGES});
        } catch (IOException e) {
            done.onWriteFailed(e.getMessage());
        }
    }
}
