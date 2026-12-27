package app.tvinto.player;

import android.app.Activity;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.View;
import android.widget.FrameLayout;
import android.widget.TextView;

/**
 * "Reconnecting…" over a channel's last picture while it is opened again
 * (LiveRecovery): top and centre, clear of the pause's badge in the corner and
 * the banner below. It takes no focus and no keys, so Back and the channel
 * keys do what they always do.
 */
final class ReconnectingNote {

    private final TextView view;

    ReconnectingNote(Activity activity) {
        float unit = ChannelOverlay.unitFor(activity);
        view = new TextView(activity);
        view.setTextColor(0xFFFFFFFF);
        view.setTypeface(Typeface.create(Typeface.DEFAULT, Typeface.BOLD));
        view.setTextSize(TypedValue.COMPLEX_UNIT_PX, 30 * unit);
        int across = Math.round(32 * unit);
        int down = Math.round(16 * unit);
        view.setPadding(across, down, across, down);
        GradientDrawable ground = new GradientDrawable();
        ground.setColor(0xE60B1220);
        ground.setCornerRadius(12 * unit);
        view.setBackground(ground);
        view.setVisibility(View.GONE);
        FrameLayout.LayoutParams place = new FrameLayout.LayoutParams(
            FrameLayout.LayoutParams.WRAP_CONTENT, FrameLayout.LayoutParams.WRAP_CONTENT, Gravity.TOP | Gravity.CENTER_HORIZONTAL);
        int margin = Math.round(96 * unit);
        place.setMargins(margin, margin, margin, margin);
        activity.addContentView(view, place);
    }

    void show() {
        view.setText(Texts.t("live.reconnecting"));
        view.setVisibility(View.VISIBLE);
    }

    void hide() {
        view.setVisibility(View.GONE);
    }
}
