// Modal dialogs (Bootstrap 4).
(function(CG) {
    'use strict';

    function modal(html) {
        return $(html).on('hidden.bs.modal', function() { $(this).remove(); });
    }

    function welcome(app) {
        const $modal = modal([
            '<div class="modal fade" tabindex="-1" role="dialog">',
                '<div class="modal-dialog" role="document">',
                    '<div class="modal-content">',
                        '<div class="modal-body">',
                            '<div class="row mb-2 mx-2">',
                                '<button type="button" class="btn btn-primary btn-lg btn-block" id="new-option" data-dismiss="modal">',
                                    '<i class="fa fa-file-o pr-1" aria-hidden="true"></i> New Project',
                                '</button>',
                            '</div>',
                            '<div class="row mt-2 mx-2">',
                                '<button type="button" class="btn btn-primary btn-lg btn-block" id="open-option" data-dismiss="modal">',
                                    '<i class="fa fa-folder-open-o pr-1" aria-hidden="true"></i> Open Project',
                                '</button>',
                            '</div>',
                        '</div>',
                    '</div>',
                '</div>',
            '</div>'
        ].join(''));

        $('#new-option', $modal).click(() => app.new());
        $('#open-option', $modal).click(() => app.open());
        $modal.modal('show');
    }

    function formatMonth(date) {
        return ('00' + date.month).substr(-2) + '/' + date.year;
    }

    function parseMonth(value) {
        const parts = value.split('/').map(part => parseInt(part, 10));
        return { month: parts[0], year: parts[1] };
    }

    // Shifts an 'mm/yyyy' value by the given number of months.
    function shiftMonth(value, months) {
        const date = parseMonth(value);
        const index = date.year * 12 + date.month - 1 + months;
        return formatMonth({ year: Math.floor(index / 12), month: index % 12 + 1 });
    }

    function settings(app, title, confirm) {
        title = title || 'Project settings';
        confirm = confirm || 'Save changes';

        const $modal = modal([
            '<div id="settingsModal" class="modal fade" tabindex="-1" role="dialog" aria-labelledby="settings modal" aria-hidden="true">',
                '<div class="modal-dialog" role="document">',
                    '<div class="modal-content">',
                        '<div class="modal-header">',
                            '<h5 class="modal-title"></h5>',
                            '<button type="button" class="close" data-dismiss="modal" aria-label="Close"><span aria-hidden="true">&times;</span></button>',
                        '</div>',
                        '<div class="modal-body">',
                            '<form class="container-fluid" novalidate>',
                                '<div class="form-group">',
                                    '<label for="project-name-input">Project name</label>',
                                    '<input type="text" class="form-control" id="project-name-input" placeholder="Enter project name">',
                                '</div>',
                                '<div class="form-row">',
                                    '<div class="col">',
                                        '<label for="calendar-title-input">Title</label>',
                                        '<input type="text" class="form-control required" id="calendar-title-input" placeholder="Enter calendar title">',
                                        '<div class="invalid-feedback">Please provide title.</div>',
                                    '</div>',
                                    '<div class="col">',
                                        '<label for="calendar-subtitle-input">Subtitle</label>',
                                        '<input type="text" class="form-control required" id="calendar-subtitle-input" placeholder="Enter calendar subtitle">',
                                        '<div class="invalid-feedback">Please provide subtitle.</div>',
                                    '</div>',
                                '</div>',
                                '<hr>',
                                '<div class="form-row">',
                                    '<div class="col">',
                                        '<label for="first-month-input">From</label>',
                                        '<input type="text" class="form-control month" id="first-month-input" placeholder="First month">',
                                        '<div class="invalid-feedback">Please choose on which month calendar should start.</div>',
                                    '</div>',
                                    '<div class="col">',
                                        '<label for="last-month-input">To</label>',
                                        '<input type="text" class="form-control month" id="last-month-input" placeholder="Last month">',
                                        '<div class="invalid-feedback">Please choose on which month calendar should end.</div>',
                                    '</div>',
                                '</div>',
                            '</form>',
                        '</div>',
                        '<div class="modal-footer">',
                            '<button type="button" class="btn btn-secondary" data-dismiss="modal">Close</button>',
                            '<button type="submit" class="btn btn-primary"></button>',
                        '</div>',
                    '</div>',
                '</div>',
            '</div>'
        ].join(''));

        const $firstMonth = $('#first-month-input', $modal);
        const $lastMonth = $('#last-month-input', $modal);
        const isValidMonth = value => /^(0[1-9]|1[0-2])\/\d{4}$/.test(value);

        const validate = function() {
            const $input = $(this);
            let valid = $input.val() != '';
            if ($input.is('.month')) {
                valid = isValidMonth($input.val());
                if (valid && isValidMonth($firstMonth.val()) && isValidMonth($lastMonth.val())) {
                    const first = parseMonth($firstMonth.val()), last = parseMonth($lastMonth.val());
                    valid = last.year * 12 + last.month >= first.year * 12 + first.month;
                }
            }
            $input.addClass(valid ? 'is-valid' : 'is-invalid');
        };
        const reset = function() { $(this).removeClass('is-invalid is-valid'); };

        $('.modal-title', $modal).text(title);
        $(':submit', $modal).text(confirm);
        $('#project-name-input', $modal).val(app.config.projectName);
        $('#calendar-title-input', $modal).val(app.config.title);
        $('#calendar-subtitle-input', $modal).val(app.config.subtitle);
        $('.required, .month', $modal).on('blur', validate).on('focus', reset);

        // Completing one end of the range fills the other for a 12-month calendar.
        $firstMonth.mask('99/9999', {
            placeholder: 'mm/yyyy',
            completed: function() {
                if (isValidMonth(this.val()))
                    $lastMonth.val(shiftMonth(this.val(), 11)).each(reset).each(validate);
            }
        }).val(formatMonth(app.config.start));
        $lastMonth.mask('99/9999', {
            placeholder: 'mm/yyyy',
            completed: function() {
                if (isValidMonth(this.val()))
                    $firstMonth.val(shiftMonth(this.val(), -11)).each(reset).each(validate);
            }
        }).val(formatMonth(app.config.end));

        $(':submit', $modal).on('click', function() {
            $('input', $modal).each(reset).trigger('blur');
            if ($('input.is-invalid', $modal).length)
                return;

            const hash = app.hashCode();
            app.config.projectName = $('#project-name-input', $modal).val();
            app.config.title = $('#calendar-title-input', $modal).val();
            app.config.subtitle = $('#calendar-subtitle-input', $modal).val();
            app.config.start = parseMonth($firstMonth.val());
            app.config.end = parseMonth($lastMonth.val());

            $modal.modal('hide');
            if (hash != app.hashCode() || confirm == 'Create') {
                if (confirm == 'Create')
                    app.config.createDate = Date.now();
                app.reset();
                app.render();
            }
        });

        $modal.modal('show');
    }

    // Runs callback directly or after confirmation when there are unsaved changes.
    function confirmDiscard(app, callback) {
        if (!app.hasUnsavedChanges()) {
            callback();
            return;
        }

        const $modal = modal([
            '<div id="warningModal" class="modal fade" tabindex="-1" role="dialog" aria-labelledby="warning modal" aria-hidden="true">',
                '<div class="modal-dialog" role="document">',
                    '<div class="modal-content">',
                        '<div class="modal-body">',
                            'This operation will discard all unsaved changes.<br>',
                            'Do you wish to proceed?',
                        '</div>',
                        '<div class="modal-footer">',
                            '<button type="button" class="btn btn-danger" data-dismiss="modal">No</button>',
                            '<button type="submit" class="btn btn-success" data-dismiss="modal">Yes</button>',
                        '</div>',
                    '</div>',
                '</div>',
            '</div>'
        ].join(''));

        let confirmed = false;
        $(':submit', $modal).on('click', () => { confirmed = true; });
        $modal.on('hidden.bs.modal', () => {
            if (confirmed)
                callback();
        }).modal({ keyboard: false, show: true });
    }

    function isValidURL(value) {
        try {
            return /^https?:$/.test(new URL(value).protocol);
        } catch (err) {
            return false;
        }
    }

    // Font chooser; resolves callback(FontRef) with an already loaded font.
    function chooseFont(callback) {
        const { FontRef, BUILTIN_NAMES, openFontLabel } = CG.fonts;
        const builtInOptions = BUILTIN_NAMES.map(name =>
            '<option value="' + name + '">' + name + ' (' + openFontLabel(name) + ')</option>').join('');

        const $modal = modal([
            '<div class="modal" tabindex="-1" role="dialog">',
                '<div class="modal-dialog" role="document">',
                    '<div class="modal-content">',
                        '<div class="modal-header">',
                            '<h5 class="modal-title">Choose font</h5>',
                            '<button type="button" class="close" data-dismiss="modal" aria-label="Close">',
                                '<span aria-hidden="true">&times;</span>',
                            '</button>',
                        '</div>',
                        '<div class="modal-body">',
                            '<div class="media">',
                                '<label class="custom-control custom-radio align-self-center mr-3">',
                                    '<input id="local-file-radio" name="radio" type="radio" class="custom-control-input" value="local">',
                                    '<span class="custom-control-indicator"></span>',
                                '</label>',
                                '<div class="media-body">',
                                    '<h5 class="mt-0">Local file</h5>',
                                    '<label class="custom-file">',
                                        '<input type="file" id="local-file-input" class="custom-file-input" accept=".ttf,.otf,.woff,.woff2">',
                                        '<span id="local-file-name" class="custom-file-control"></span>',
                                    '</label>',
                                    '<div class="invalid-feedback">Please choose a supported font file (TTF, OTF, WOFF).</div>',
                                '</div>',
                            '</div>',

                            '<div class="media">',
                                '<label class="custom-control custom-radio align-self-center mr-3">',
                                    '<input id="remote-file-radio" name="radio" type="radio" class="custom-control-input" value="remote">',
                                    '<span class="custom-control-indicator"></span>',
                                '</label>',
                                '<div class="media-body">',
                                    '<h5 class="mt-2">Remote file</h5>',
                                    '<input type="text" class="form-control" id="remote-file-input" placeholder="Enter URL of font file or stylesheet">',
                                    '<input type="text" class="form-control" id="remote-font-name" placeholder="Enter remote font name">',
                                    '<div class="invalid-feedback">Please provide valid URL of an accessible font.</div>',
                                '</div>',
                            '</div>',

                            '<div class="media">',
                                '<label class="custom-control custom-radio align-self-center mr-3">',
                                    '<input id="built-in-radio" name="radio" type="radio" class="custom-control-input" value="built-in">',
                                    '<span class="custom-control-indicator"></span>',
                                '</label>',
                                '<div class="media-body">',
                                    '<h5 class="mt-2">Built-in font</h5>',
                                    '<select class="form-control" id="built-in-input">' + builtInOptions + '</select>',
                                '</div>',
                            '</div>',
                        '</div>',
                        '<div class="modal-footer">',
                            '<button type="button" class="btn btn-secondary" data-dismiss="modal">Close</button>',
                            '<button type="submit" class="btn btn-primary">Change</button>',
                        '</div>',
                    '</div>',
                '</div>',
            '</div>'
        ].join(''));

        const $localInput = $('#local-file-input', $modal);
        const $remoteInput = $('#remote-file-input', $modal);
        const $remoteName = $('#remote-font-name', $modal);
        const $builtinInput = $('#built-in-input', $modal);
        const invalid = $input => $input.addClass('is-invalid').closest('.media-body').find('.invalid-feedback').show();

        $('.media input:not(:radio), .media select', $modal).on('focus click', function() {
            const $body = $(this).closest('.media');
            $body.find('.is-invalid').removeClass('is-invalid');
            $body.find('.invalid-feedback').hide();
            $body.find(':radio').prop('checked', true);
        });
        $localInput.on('change', () => {
            const file = $localInput.prop('files')[0];
            $('#local-file-name', $modal).text(file ? file.name : '');
        });

        const sources = {
            local: async () => {
                const file = $localInput.prop('files')[0];
                if (!file || !FontRef.isSupportedFile(file.name))
                    throw $localInput;
                const asset = await CG.assets.fromBlob(file);
                return new FontRef($.hash(asset.id), asset);
            },
            remote: async () => {
                const url = $remoteInput.val().trim();
                if (!isValidURL(url))
                    throw $remoteInput;
                return new FontRef($remoteName.val() || $.hash(url), url);
            },
            'built-in': async () => new FontRef($builtinInput.val(), 'built-in')
        };

        const $submit = $(':submit', $modal).on('click', async function() {
            const kind = $(':radio:checked', $modal).val();
            if (!kind)
                return;

            $submit.prop('disabled', true);
            try {
                const font = await sources[kind]();
                await font.load();
                $modal.modal('hide');
                callback(font);
            } catch (err) {
                if (err instanceof $) {
                    invalid(err);
                } else {
                    console.error(err);
                    invalid(kind === 'local' ? $localInput : kind === 'remote' ? $remoteInput : $builtinInput);
                }
            } finally {
                $submit.prop('disabled', false);
            }
        });

        $modal.modal('show');
    }

    CG.dialogs = { welcome, settings, confirmDiscard, chooseFont };
})(window.CG = window.CG || {});
