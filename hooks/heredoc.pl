#!/usr/bin/env perl
#
# heredoc.pl — separate the command lines of a shell command from heredoc bodies.
#
# A hook that inspects a Bash command must not treat text inside a heredoc as
# something about to run. That text is file content being written:
#
#     cat > loader.py <<'EOF'
#     """Setup: pip install -r requirements.txt"""      <- content, not a command
#     EOF
#     python loader.py                                  <- an actual command
#
# Usage (command on stdin):
#   heredoc.pl strip   print only the command lines
#   heredoc.pl mark    print every line prefixed "C:" (command) or "H:" (body)
#
# The delimiter line that closes a heredoc counts as a command line: it is shell
# syntax, not content. An unterminated heredoc leaves the rest of the input
# classified as body, which makes callers under-enforce rather than corrupt text.

use strict;
use warnings;

my $mode = shift // 'strip';
die "usage: heredoc.pl strip|mark\n" unless $mode eq 'strip' or $mode eq 'mark';

my @open;    # heredocs awaiting their delimiter: [delimiter, strips_leading_tabs]

while (my $line = <STDIN>) {
    my $nl = ($line =~ s/(\r?\n)\z//) ? $1 : '';
    my $is_command;

    if (@open) {
        my ($delim, $indented) = @{ $open[0] };
        my $candidate = $line;
        $candidate =~ s/^[ \t]+// if $indented;
        if ($candidate eq $delim) {
            shift @open;
            $is_command = 1;
        } else {
            $is_command = 0;
        }
    } else {
        $is_command = 1;
        # One line may open several heredocs; they close in the order opened.
        # (?<!<) and (?!<) keep the here-string operator <<< from matching.
        while ($line =~ /(?<!<)<<(-?)(?!<)\s*(?:(['"])([A-Za-z_]\w*)\2|([A-Za-z_]\w*))/g) {
            push @open, [ defined $3 ? $3 : $4, $1 eq '-' ? 1 : 0 ];
        }
    }

    if ($mode eq 'mark') {
        print(($is_command ? 'C:' : 'H:') . $line . $nl);
    } elsif ($is_command) {
        print $line . $nl;
    }
}
